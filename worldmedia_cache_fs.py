from __future__ import annotations

import os
import stat
from contextlib import ExitStack, contextmanager
from pathlib import Path


def valid_component(name):
    return bool(name) and name not in (".", "..") and not any(c in name for c in "/\\:\0")


if os.name == "nt":
    import ctypes as ct
    from ctypes import wintypes as wt

    class _UnicodeString(ct.Structure):
        _fields_ = [("length", wt.USHORT), ("capacity", wt.USHORT), ("buffer", ct.c_void_p)]

    class _ObjectAttributes(ct.Structure):
        _fields_ = [
            ("length", wt.ULONG), ("root", wt.HANDLE), ("name", ct.POINTER(_UnicodeString)),
            ("attributes", wt.ULONG), ("security", ct.c_void_p), ("quality_of_service", ct.c_void_p),
        ]

    class _IoStatusBlock(ct.Structure):
        _fields_ = [("status_or_pointer", ct.c_void_p), ("information", ct.c_size_t)]

    class _DirectoryEntry(ct.Structure):
        # FILE_FULL_DIR_INFO. FileName immediately follows EaSize.
        _fields_ = [
            ("next_offset", wt.DWORD), ("index", wt.DWORD), ("creation", ct.c_int64),
            ("access", ct.c_int64), ("modified", ct.c_int64), ("change", ct.c_int64),
            ("size", ct.c_int64), ("allocation", ct.c_int64), ("attributes", wt.DWORD),
            ("name_bytes", wt.DWORD), ("ea_size", wt.DWORD), ("name", wt.WCHAR * 1),
        ]

    def _bind(dll, name, result, *args):
        func = getattr(dll, name)
        func.restype = result
        func.argtypes = args
        return func

    _kernel = ct.WinDLL("kernel32", use_last_error=True)
    _ntdll = ct.WinDLL("ntdll")
    _create = _bind(_kernel, "CreateFileW", wt.HANDLE, wt.LPCWSTR, wt.DWORD, wt.DWORD,
                    ct.c_void_p, wt.DWORD, wt.DWORD, wt.HANDLE)
    _close = _bind(_kernel, "CloseHandle", wt.BOOL, wt.HANDLE)
    _info = _bind(_kernel, "GetFileInformationByHandleEx", wt.BOOL, wt.HANDLE,
                  ct.c_int, ct.c_void_p, wt.DWORD)
    _file_type = _bind(_kernel, "GetFileType", wt.DWORD, wt.HANDLE)
    _set_info = _bind(_kernel, "SetFileInformationByHandle", wt.BOOL, wt.HANDLE,
                      ct.c_int, ct.c_void_p, wt.DWORD)
    _read_file = _bind(_kernel, "ReadFile", wt.BOOL, wt.HANDLE, ct.c_void_p,
                       wt.DWORD, ct.POINTER(wt.DWORD), ct.c_void_p)
    _nt_open = _bind(_ntdll, "NtOpenFile", wt.LONG, ct.POINTER(wt.HANDLE), wt.ULONG,
                     ct.POINTER(_ObjectAttributes), ct.POINTER(_IoStatusBlock), wt.ULONG, wt.ULONG)
    _win_error = _bind(_ntdll, "RtlNtStatusToDosError", wt.ULONG, wt.LONG)

    _FILE_SHARE_READ_WRITE = 3
    _FILE_READ_ATTRIBUTES = 0x80
    _FILE_LIST_DIRECTORY = _FILE_READ_DATA = 1
    _DELETE = 0x10000
    _SYNCHRONIZE = 0x100000
    _FILE_OPEN_REPARSE_POINT = 0x200000
    _FILE_SYNCHRONOUS_IO_NONALERT = 0x20
    _OBJ_CASE_INSENSITIVE = 0x40
    _OBJ_DONT_REPARSE = 0x1000
    _FILE_ATTRIBUTE_DIRECTORY = 0x10
    _FILE_ATTRIBUTE_DEVICE = 0x40
    _FILE_ATTRIBUTE_REPARSE_POINT = 0x400

    def _mode(attributes):
        if attributes & (_FILE_ATTRIBUTE_REPARSE_POINT | _FILE_ATTRIBUTE_DEVICE):
            return 0
        return stat.S_IFDIR if attributes & _FILE_ATTRIBUTE_DIRECTORY else stat.S_IFREG

    @contextmanager
    def _checked_handle(handle, expected_mode):
        try:
            # FileAttributeTagInfo consists of two DWORDs.
            data = (wt.DWORD * 2)()
            if not _info(handle, 9, data, ct.sizeof(data)):
                raise ct.WinError(ct.get_last_error())
            if _file_type(handle) != 1 or _mode(data[0]) != expected_mode:
                raise OSError("Unexpected cache object type")
            yield handle
        finally:
            _close(handle)

    def _open_anchor(anchor):
        if anchor.startswith("\\\\.\\"):
            raise OSError("Unexpected cache device path")
        # Use verbatim paths so the Win32 layer does not rewrite components.
        if not anchor.startswith("\\\\?\\"):
            anchor = "\\\\?\\UNC\\" + anchor[2:] if anchor.startswith("\\\\") else "\\\\?\\" + anchor
        handle = _create(anchor, _FILE_LIST_DIRECTORY | _FILE_READ_ATTRIBUTES,
                         _FILE_SHARE_READ_WRITE, None, 3, 0x02200000, None)
        if handle == ct.c_void_p(-1).value:
            raise ct.WinError(ct.get_last_error())
        return _checked_handle(handle, stat.S_IFDIR)

    def _open_child(parent, name, *, directory, delete=False):
        # Every open uses one component relative to a verified directory handle.
        # Denying delete sharing pins the opened object through the operation.
        encoded = name.encode("utf-16-le", errors="surrogatepass")
        buffer = ct.create_string_buffer(encoded)
        nt_name = _UnicodeString(len(encoded), len(encoded), ct.addressof(buffer))
        attrs = _ObjectAttributes(ct.sizeof(_ObjectAttributes), parent, ct.pointer(nt_name),
                                  _OBJ_CASE_INSENSITIVE | _OBJ_DONT_REPARSE, None, None)
        handle = wt.HANDLE()
        io = _IoStatusBlock()
        access = _FILE_READ_ATTRIBUTES | _SYNCHRONIZE
        access |= _DELETE if delete else (_FILE_LIST_DIRECTORY if directory else _FILE_READ_DATA)
        status = _nt_open(ct.byref(handle), access, ct.byref(attrs), ct.byref(io),
                          _FILE_SHARE_READ_WRITE, _FILE_OPEN_REPARSE_POINT | _FILE_SYNCHRONOUS_IO_NONALERT)
        if status < 0:
            raise ct.WinError(_win_error(status))
        return _checked_handle(handle, stat.S_IFDIR if directory else stat.S_IFREG)

    def directory_entries(handle, stopped):
        buffer = ct.create_string_buffer(64 * 1024)
        while not stopped():
            if not _info(handle, 14, buffer, len(buffer)):  # FileFullDirectoryInfo
                error = ct.get_last_error()
                if error != 18:  # ERROR_NO_MORE_FILES
                    raise ct.WinError(error)
                return
            offset = 0
            while True:
                entry = _DirectoryEntry.from_buffer(buffer, offset)
                name = ct.wstring_at(ct.addressof(buffer) + offset + _DirectoryEntry.name.offset,
                                     entry.name_bytes // 2)
                yield name, _mode(entry.attributes), entry.size, (entry.modified - 116444736000000000) / 10000000
                if not entry.next_offset:
                    break
                offset += entry.next_offset

    def _read_bytes(handle):
        buffer = ct.create_string_buffer(8192)
        chunks = []
        count = wt.DWORD()
        while True:
            if not _read_file(handle, buffer, len(buffer), ct.byref(count), None):
                raise ct.WinError(ct.get_last_error())
            if not count.value:
                return b"".join(chunks)
            chunks.append(buffer.raw[:count.value])

    def _delete_child(parent, name, handle, *, directory):
        # FileDispositionInfo deletes the very object checked by _open_child.
        disposition = ct.c_ubyte(1)
        if not _set_info(handle, 4, ct.byref(disposition), ct.sizeof(disposition)):
            raise ct.WinError(ct.get_last_error())

else:
    @contextmanager
    def _open_child(parent, name, *, directory, delete=False):
        if delete:
            # POSIX unlinkat/rmdir never follows the final component.
            mode = os.stat(name, dir_fd=parent, follow_symlinks=False).st_mode
            if (stat.S_ISDIR if directory else stat.S_ISREG)(mode):
                yield None
                return
            raise OSError("Unexpected cache object type")
        flags = os.O_RDONLY | os.O_NOFOLLOW | (os.O_DIRECTORY if directory else os.O_NONBLOCK)
        fd = os.open(name, flags, dir_fd=parent)
        try:
            if not directory and not stat.S_ISREG(os.fstat(fd).st_mode):
                raise OSError("Unexpected cache file type")
            yield fd
        finally:
            os.close(fd)

    def _open_anchor(anchor):
        return _open_child(None, anchor, directory=True)

    def directory_entries(handle, stopped):
        with os.scandir(handle) as entries:
            for entry in entries:
                if stopped():
                    return
                try:
                    st = entry.stat(follow_symlinks=False)
                except OSError:
                    continue
                yield entry.name, st.st_mode, st.st_size, st.st_mtime

    def _read_bytes(handle):
        with open(handle, "rb", closefd=False) as stream:
            return stream.read()

    def _delete_child(parent, name, handle, *, directory):
        (os.rmdir if directory else os.unlink)(name, dir_fd=parent)


@contextmanager
def open_state_root(path, stopped=lambda: False):
    path = Path(path).absolute()
    if not path.anchor or not all(valid_component(name) for name in path.parts[1:]):
        raise OSError("Invalid cache state root")
    with _open_anchor(path.anchor) as anchor, open_directory(anchor, path.parts[1:], stopped) as root:
        yield root


@contextmanager
def open_directory(root, parts, stopped):
    with ExitStack() as handles:
        current = root
        for name in parts:
            if stopped() or not valid_component(name):
                raise OSError("Cache directory open rejected")
            current = handles.enter_context(_open_child(current, name, directory=True))
        yield current


def read_policy(root, filename, stopped):
    with open_directory(root, ("state",), stopped) as state:
        if stopped():
            raise OSError("Cache policy read cancelled")
        with _open_child(state, filename, directory=False) as file:
            return _read_bytes(file)


def delete_entry(root, parts, stopped, *, directory=False):
    if not parts or not valid_component(parts[-1]):
        return False
    try:
        with open_directory(root, parts[:-1], stopped) as parent:
            if stopped():
                return False
            with _open_child(parent, parts[-1], directory=directory, delete=True) as handle:
                if stopped():
                    return False
                _delete_child(parent, parts[-1], handle, directory=directory)
        return True
    except OSError:
        return False
