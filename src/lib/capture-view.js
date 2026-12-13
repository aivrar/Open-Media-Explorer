/** Pure player capture-action state mapping. */

export const CAPTURE_VIEW_STATES = Object.freeze([
  'download', 'record', 'stop-recording', 'checking', 'installing',
  'downloading', 'finalizing', 'completed', 'failed', 'unavailable',
]);

const RECORD_KINDS = new Set(['record-audio', 'record-video']);
const ACTIVE_STATES = new Set(['queued', 'preparing', 'running', 'stopping', 'finalizing']);

function elapsed(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

function bytes(value, compact = false) {
  const size = Math.max(0, Number(value) || 0);
  if (size < 1024) return `${Math.floor(size)} B`;
  const format = (amount) => compact ? Number(amount.toPrecision(3)) : amount.toFixed(1);
  if (size < 1024 ** 2) return `${format(size / 1024)} KB`;
  if (size < 1024 ** 3) return `${format(size / 1024 ** 2)} MB`;
  return `${format(size / 1024 ** 3)} GB`;
}

// `status` is the full sentence: the Record button's hover text and
// description, and what the polite live region announces. `notice` is what
// the player bar shows beside the button: only progress, a result or an
// error (a capture under way, done or failed). A standing hint ("Live media
// can be recorded.") has no notice; it is on the button's hover only.
function base(state, label, options = {}) {
  return {
    state, label, action: options.action || null, disabled: Boolean(options.disabled),
    disabledReason: options.disabledReason || '', status: options.status || '',
    notice: options.notice ?? (options.hint ? '' : (options.status || '')),
    tone: options.tone || 'neutral', progress: options.progress ?? null,
    indeterminate: Boolean(options.indeterminate), jobId: options.jobId || '',
    secondaryAction: options.secondaryAction || null,
    secondaryLabel: options.secondaryLabel || '',
  };
}

export function jobStatus(job, currentItemId) {
  const isRecording = RECORD_KINDS.has(job.kind);
  const ownsCurrent = Boolean(currentItemId && job.item_id === currentItemId);
  const otherTitle = !ownsCurrent && job.title ? ` \u201c${job.title}\u201d` : '';
  const timing = elapsed(job.elapsed_seconds);

  if (job.state === 'queued' || job.state === 'preparing') {
    if (isRecording) {
      return base('checking', 'Preparing\u2026', {
        disabled: true, disabledReason: 'Recording is being prepared.',
        status: `Preparing recording${otherTitle} \u2022 ${timing}`,
        notice: `Preparing \u2022 ${timing}`,
        indeterminate: true, jobId: job.id,
        secondaryAction: 'cancel', secondaryLabel: 'Cancel',
      });
    }
    return base('downloading', 'Cancel download', {
      action: 'cancel', status: `Preparing download \u2022 ${timing}`,
      indeterminate: true, jobId: job.id,
    });
  }
  if (job.state === 'running') {
    if (isRecording) {
      return base('stop-recording', 'Stop recording', {
        action: 'stop', tone: 'recording',
        status: `Recording${otherTitle} \u2022 ${timing} \u2022 ${bytes(job.bytes_written)}`,
        indeterminate: true, jobId: job.id,
      });
    }
    const percent = Number.isFinite(job.progress) ? Math.round(job.progress * 100) : null;
    return base('downloading', 'Cancel download', {
      action: 'cancel', tone: 'active',
      status: `Downloading \u2022 ${percent == null ? bytes(job.bytes_written) : `${percent}% \u2022 ${bytes(job.bytes_written)}`} \u2022 ${timing}`,
      progress: Number.isFinite(job.progress) ? job.progress : null,
      indeterminate: !Number.isFinite(job.progress), jobId: job.id,
    });
  }
  if (job.state === 'stopping') {
    return base('stop-recording', 'Stopping\u2026', {
      disabled: true, disabledReason: 'FFmpeg is stopping and flushing the recording.',
      status: `Stopping recording${otherTitle} \u2022 ${timing}`,
      indeterminate: true, tone: 'recording', jobId: job.id,
    });
  }
  if (job.state === 'finalizing') {
    return base('finalizing', 'Finalizing\u2026', {
      disabled: true, disabledReason: 'The media file is being validated and finalized.',
      status: `${isRecording ? 'Finalizing recording' : 'Finalizing download'}${otherTitle} \u2022 ${timing}`,
      indeterminate: true, tone: 'active', jobId: job.id,
    });
  }
  if (job.state === 'completed') {
    const size = bytes(job.bytes_written);
    const noticeSize = isRecording ? bytes(job.bytes_written, true) : size;
    return base('completed', 'Open folder', {
      action: 'open-folder', tone: 'success', jobId: job.id,
      status: `${isRecording ? 'Recording' : 'Download'} complete \u2022 ${size} \u2022 ${timing}`,
      notice: `Saved \u2022 ${noticeSize} \u2022 ${timing}`,
      secondaryAction: 'again', secondaryLabel: isRecording ? 'Record again' : 'Download again',
    });
  }
  const cancelled = job.state === 'cancelled';
  return base('failed', 'Retry', {
    action: 'retry', tone: cancelled ? 'neutral' : 'danger', jobId: job.id,
    status: cancelled ? 'Capture cancelled.' : (job.error?.message || 'Capture failed.'),
    secondaryAction: job.output_path ? 'open-folder' : null,
    secondaryLabel: job.output_path ? 'Open recoverable file folder' : '',
  });
}

export function captureJobMatches(job, itemId, downloadPart) {
  return Boolean(itemId && job.item_id === itemId && job.kind !== 'ffmpeg-install'
    && (job.kind !== 'download' || (job.download_part || '') === downloadPart));
}

export const RECORDING_LIMIT = 4;

export function activeRecordings(jobs) {
  return jobs.filter((job) => RECORD_KINDS.has(job.kind) && ACTIVE_STATES.has(job.state));
}

export function deriveCaptureView({
  item = null, capability = 'unavailable', jobs = [], toolState = null,
  transient = null, ignoredJobIds = new Set(), finite = false, unplayable = false, downloadPart = '',
  recordingLimit = RECORDING_LIMIT,
} = {}) {
  const visibleJobs = Array.isArray(jobs)
    ? jobs.filter((job) => job && !ignoredJobIds.has(job.id))
    : [];
  const recordings = activeRecordings(visibleJobs);
  const current = recordings.find((job) => !job.pending && captureJobMatches(job, item?.id, downloadPart));
  if (current) return jobStatus(current, item.id);

  if (transient === 'checking') {
    const operation = capability === 'download' ? 'download' : 'recording';
    return base('checking', 'Preparing\u2026', {
      disabled: true, disabledReason: 'The capture action is being prepared.',
      status: `Preparing ${operation}\u2026`, indeterminate: true,
    });
  }
  if (transient === 'installing' || (toolState === 'installing' && RECORD_KINDS.has(capability))) {
    return base('installing', 'Installing FFmpeg\u2026', {
      disabled: true, disabledReason: 'FFmpeg is being installed and verified.',
      status: 'Installing and verifying FFmpeg\u2026', indeterminate: true,
      secondaryAction: 'cancel-install', secondaryLabel: 'Cancel install',
    });
  }

  const recordable = RECORD_KINDS.has(capability);
  const relevant = item?.id
    ? visibleJobs.find((job) => captureJobMatches(job, item.id, downloadPart))
    : visibleJobs.find((job) => job.kind === 'download' && ACTIVE_STATES.has(job.state));

  if (!recordable && capability !== 'download' && !relevant && recordings.length) {
    if (recordings.length === 1 && !recordings[0].pending) return jobStatus(recordings[0], item?.id);
    const count = recordings.length === 1 ? '1 pending recording' : recordings.length + ' active recordings';
    return base('stop-recording', 'Recordings', {
      action: 'recordings', tone: 'recording',
      status: count + '. Choose a recording to stop or cancel.',
      notice: count,
    });
  }
  if (recordable && recordings.length >= recordingLimit) {
    const reason = `Live recording limit reached (${recordingLimit}). Stop a recording before starting another.`;
    return base('record', capability === 'record-video' ? 'Record video' : 'Record audio', {
      action: 'recordings', status: reason, notice: 'Recording limit reached',
    });
  }

  if (relevant) return jobStatus(relevant, item?.id || '');

  let view;
  if (capability === 'download') {
    view = base('download', 'Download', {
      action: 'download', status: 'Original media can be downloaded.', hint: true,
    });
  } else if (recordable && unplayable) {
    // `unplayable`: the start of this item failed before any stream was
    // attached (its address does not exist, for example), so there is nothing
    // to record until it plays.
    view = base('record', capability === 'record-video' ? 'Record video' : 'Record audio', {
      disabled: true, disabledReason: 'This item is not playing.',
      status: 'Recording is available once this item plays.', hint: true,
    });
  } else if (recordable) {
    view = base('record', capability === 'record-video' ? 'Record video' : 'Record audio', {
      action: 'record', status: 'Live media can be recorded.',
      hint: true,
    });
  } else if (capability === 'checking') {
    view = base('checking', 'Checking\u2026', {
      disabled: true, disabledReason: 'The media source is still being resolved.',
      status: 'Checking media capability\u2026', indeterminate: true, hint: true,
    });
  } else {
    view = base('unavailable', 'Unavailable', {
      disabled: true, disabledReason: 'This item has no downloadable original or recordable stream.',
      status: finite ? 'This is a finite stream. No download is available.'
        : (item ? 'Download and recording are unavailable for this item.' : ''), hint: true,
    });
  }

  const backgroundDownloads = visibleJobs.filter(
    (job) => job.kind === 'download' && ACTIVE_STATES.has(job.state),
  ).length;
  if (backgroundDownloads) {
    const plural = backgroundDownloads === 1 ? '' : 's';
    view.status += `${view.status ? ' ' : ''}${backgroundDownloads} download${plural} ${backgroundDownloads === 1 ? 'continues' : 'continue'} in the background.`;
    // Work under way, so it is shown (in short) beside the button.
    view.notice = `${backgroundDownloads} download${plural} in the background`;
  }
  return view;
}

export { isEqCurveActive } from './eq-store.js';
