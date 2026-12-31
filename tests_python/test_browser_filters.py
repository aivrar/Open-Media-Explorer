"""Browser Shield matching, public downloads, portable storage and authenticated routes."""
from __future__ import annotations

import http.client
import json
import os
import socket
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_browser_filters as filters
import worldmedia_browser_store as browser_store
import worldmedia_server as server
from worldmedia_browser import NativeBrowserHost
from worldmedia_browser_filters import BrowserFilterStore, FilterFetchError, normalize_filter_url
from worldmedia_psl import normalize_host, public_suffix, registrable_domain


# Each pair of (Unicode, ASCII) labels collapses under IDNA 2003.
_IDNA_SITE_PAIRS = (
    (("می\u200cخواهم", "xn--mgbn2ecje63gr19l"), ("میخواهم", "xn--mgbn2ecje63g")),
    (("بَ\u200cت", "xn--ngbe1iz95i"), ("بَت", "xn--ngbe1i")),
    (("क्\u200dष", "xn--11b2ezcw70k"), ("क्ष", "xn--11b2ezc")),
    (("क्\u200cष्\u200dय", "xn--11b6cxa1gb0506aja"), ("क्ष्य", "xn--11b6cxa1gb")),
    (("faß", "xn--fa-hia"), ("fass", "fass")),
    (("ος", "xn--0xag"), ("οσ", "xn--0xai")),
)


class PublicSuffixTests(unittest.TestCase):
    def test_longest_rule_and_implicit_default(self):
        for host, suffix, site in (
            ("WWW.Example.COM.", "com", "example.com"),
            ("media.news.co.ke", "co.ke", "news.co.ke"),
            ("a.school.k12.ca.us", "k12.ca.us", "school.k12.ca.us"),
            ("a.co.uk", "co.uk", "a.co.uk"),
            ("cdn.a.com.tw", "com.tw", "a.com.tw"),
            ("static.bucket.s3.amazonaws.com", "s3.amazonaws.com", "bucket.s3.amazonaws.com"),
            ("a.blog.github.io", "github.io", "blog.github.io"),
            ("a.site.com.bd", "com.bd", "site.com.bd"),
            ("a.site.bd", "bd", "site.bd"),
            ("a.site.unknown", "unknown", "site.unknown"),
            ("localhost", "localhost", "localhost"),
            ("co.uk", "co.uk", "co.uk"),
        ):
            with self.subTest(host=host):
                self.assertEqual(public_suffix(host), suffix)
                self.assertEqual(registrable_domain(host), site)

    def test_wildcards_consume_one_label_and_exceptions_take_precedence(self):
        for host, suffix, site in (
            ("a.ck", "a.ck", "a.ck"),
            ("cdn.shop.a.ck", "a.ck", "shop.a.ck"),
            ("www.ck", "ck", "www.ck"),
            ("a.b.www.ck", "ck", "www.ck"),
            ("kawasaki.jp", "jp", "kawasaki.jp"),
            ("a.shop.town.kawasaki.jp", "town.kawasaki.jp", "shop.town.kawasaki.jp"),
            ("cdn.city.kawasaki.jp", "kawasaki.jp", "city.kawasaki.jp"),
        ):
            with self.subTest(host=host):
                self.assertEqual(public_suffix(host), suffix)
                self.assertEqual(registrable_domain(host), site)

    def test_unicode_and_punycode_have_the_same_ascii_site(self):
        for host, suffix, site in (
            ("WWW.BÜCHER.DE.", "de", "xn--bcher-kva.de"),
            ("www.bu\u0308cher.de", "de", "xn--bcher-kva.de"),
            ("www.faß.de", "de", "xn--fa-hia.de"),
            ("www.食狮。公司.cn", "xn--55qx5d.cn", "xn--85x722f.xn--55qx5d.cn"),
            ("www.例子.中国", "xn--fiqs8s", "xn--fsqu00a.xn--fiqs8s"),
        ):
            for spelling in (host, "cdn." + site.upper()):
                with self.subTest(host=spelling):
                    self.assertEqual(public_suffix(spelling), suffix)
                    self.assertEqual(registrable_domain(spelling), site)

    def test_nontransitional_labels_keep_distinct_site_keys(self):
        for pair in _IDNA_SITE_PAIRS:
            for unicode_label, ascii_label in pair:
                for label in (unicode_label, ascii_label, ascii_label.upper()):
                    with self.subTest(label=label):
                        host = f"cdn.{label}.co.uk"
                        self.assertEqual(normalize_host(host), f"cdn.{ascii_label}.co.uk")
                        self.assertEqual(registrable_domain(host), f"{ascii_label}.co.uk")

    def test_deviation_labels_use_nfc_and_the_encoded_length_limit(self):
        self.assertEqual(normalize_host("a\u030aß.test"), "xn--zcal.test")
        self.assertEqual(normalize_host("ΟΣ.test"), "xn--0xai.test")  # Capital Σ maps to σ, not ς.
        self.assertEqual(normalize_host("ßςक्\u200dष्\u200cय.test"), "xn--zca29l3ug8crb1ib8967bga.test")
        # The 63-byte A-label fits even though IDNA 2003 expands each ß to ss.
        for size in (63, 64):
            label = "ß" * (size - 6)
            encoded = "xn--" + label.encode("punycode").decode("ascii")
            self.assertEqual(len(encoded), size)
            expected = encoded + ".test" if size == 63 else ""
            for spelling in (label, encoded):
                with self.subTest(label=spelling):
                    self.assertEqual(normalize_host(spelling + ".test"), expected)

    def test_invalid_unicode_labels_and_their_punycode_are_rejected(self):
        for label in ("\u200c", "\u200d", "\u200c\u200d", "\u200b\u200c", "foo\u200cbar",
                      "ا\u200cب", "ب\u200dت", "क\u200dष", "क्\u200d\u200cष", "ß\u200d",
                      "\u0301ß", "ß\ud800", "ß\x00", "a\x85ς", "a ς", "ß\u00a0", "-ß", "ß-"):
            for spelling in (label, "xn--" + label.encode("punycode").decode("ascii")):
                with self.subTest(label=spelling):
                    self.assertEqual(normalize_host(spelling + ".test"), "")
                    self.assertEqual(registrable_domain(spelling + ".test"), "")

    def test_malformed_or_noncanonical_punycode_is_rejected(self):
        for label in (
            "xn--", "xn--abc-", "xn--zzzzzz", "xn--a",
            "xn---zca", "ｘｎ---zca",  # Redundant delimiter, including after width mapping.
            "xn--bcher-2pa",  # Uppercase Ü.
            "xn--bucher-xyd", "xn--a-qfa87n",  # Non-NFC bücher and åß.
        ):
            with self.subTest(label=label):
                self.assertEqual(normalize_host(label + ".test"), "")
                self.assertEqual(registrable_domain(label + ".test"), "")

    def test_ip_literals_have_no_suffix_and_keep_the_whole_address(self):
        for host, site in (("192.0.2.1", "192.0.2.1"), ("192.0.2.1.", "192.0.2.1"),
                           ("[2001:0DB8::1]", "2001:db8::1"), ("::1", "::1")):
            with self.subTest(host=host):
                self.assertEqual(public_suffix(host), "")
                self.assertEqual(registrable_domain(host), site)

    def test_invalid_hosts_are_safe(self):
        for host in ("", ".", ".example.com", "a..com", "bad host", "bad:host", "[::1",
                     " faß.test", "xn--fa-hia.test\t", "\ud800.com", "a.\u200b.com", "ü" * 64 + ".org",
                     "x" * 64 + ".org", ".".join(["x" * 63] * 4)):
            with self.subTest(host=host):
                self.assertEqual(normalize_host(host), "")
                self.assertEqual(public_suffix(host), "")
                self.assertEqual(registrable_domain(host), "")


class FilterTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.store = BrowserFilterStore(self.root)

    def test_hosts_exceptions_and_builtin(self):
        check = self.store.should_block
        page = "https://music.example/"
        self.assertTrue(check("https://ads.doubleclick.net/pixel", page))
        self.assertFalse(check("https://ads.doubleclick.net/pixel", "https://doubleclick.net/"))
        self.assertFalse(check("https://ads.doubleclick.net/pixel", page, "document"))
        result = self.store.import_text("Imported", """[Adblock Plus 2.0]
            ! Comment
            # Hosts
            0.0.0.0 ads.test # comment
            127.0.0.1 pixel.test
            ||blocked.test^
            @@||safe.blocked.test^
            @@||doubleclick.net^$image
        """)
        self.assertEqual(result["totals"], {"network_rules": 5, "cosmetic_rules": 0, "ignored_rules": 0})
        self.store.set_custom("||blocked.test^\n@@||pixel.test^\n@@||music.example^$document")
        for host in ("ads.test", "sub.ads.test", "x.blocked.test", "doubleclick.net"):
            self.assertTrue(check(f"https://{host}/", "https://other.org"))
            self.assertFalse(check(f"https://{host}/", page))
            self.assertFalse(check(f"https://{host}/", "https://www.music.example/album"))
        for host in ("notads.test", "blocked.test.dev", "pixel.test", "safe.blocked.test"):
            self.assertFalse(check(f"https://{host}/", "https://other.org"))
        self.assertFalse(check("https://doubleclick.net/ad", "https://other.org", "image"))
        self.store.set_builtin(False)
        self.assertFalse(check("https://doubleclick.net/ad", "https://other.org"))
        self.assertTrue(check("https://ads.test/"))
        self.store.set_custom("@@$document,domain=trusted.org|~ads.trusted.org")
        self.assertFalse(check("https://ads.test/", "https://trusted.org/"))
        self.assertTrue(check("https://ads.test/", "https://ads.trusted.org/"))

    def test_options_page_scopes_and_resource_types(self):
        check = self.store.should_block
        self.store.set_custom("""||cdn.example^$third-party,script,domain=a.com|~except.a.com
            ||local.example^$~third-party,~image
            ||first.org^$first-party
            ||except.test^$~script,domain=~b.com
            ||badoption.test^$redirect=noop.js
        """)
        for page, kind, result in (("sub.a.com", "script", True), ("a.com", "image", False),
                                   ("except.a.com", "script", False), ("c.com", "script", False)):
            self.assertEqual(check("https://cdn.example/js", f"https://{page}/", kind), result)
        self.assertTrue(check("https://local.example/", "https://www.local.example/", "media"))
        self.assertFalse(check("https://local.example/", "https://third.org/", "media"))
        self.assertFalse(check("https://local.example/", "https://local.example/", "image"))
        self.assertTrue(check("https://static.first.org/", "https://first.org/"))
        self.assertFalse(check("https://first.org/", "https://elsewhere.org/"))
        self.assertFalse(check("https://except.test/", "https://b.com/"))
        self.assertFalse(check("https://except.test/", "https://other.com/", "script"))
        self.assertTrue(check("https://except.test/", "https://other.com/", "image"))
        self.assertFalse(check("https://badoption.test/"))
        for kind in ("script", "image", "stylesheet", "xmlhttprequest", "subdocument", "media", "font",
                     "ping", "websocket", "other"):
            with self.subTest(kind=kind):
                self.store.set_custom("||track.example^$" + kind)
                url = "wss://track.example/" if kind == "websocket" else "https://track.example/"
                self.assertTrue(check(url, resource_type=kind))
                self.assertFalse(check(url, resource_type="script" if kind != "script" else "image"))

    def test_third_party_across_multi_label_suffixes(self):
        for page, target in (("news.co.uk", "ads.co.uk"), ("site.com.tw", "ad.com.tw"),
                             ("news.co.ke", "ads.co.ke"), ("school1.k12.ca.us", "school2.k12.ca.us"),
                             ("bucket1.s3.amazonaws.com", "bucket2.s3.amazonaws.com"),
                             ("news.a.ck", "ads.a.ck"), ("shop.ck", "www.ck"),
                             ("news.com.au", "ads.com.au"), ("site.co.jp", "ad.co.jp"),
                             ("blog.github.io", "ad.github.io"), ("news.pages.dev", "ads.pages.dev")):
            with self.subTest(page=page):
                self.store.set_custom(f"||{target}^$third-party")
                self.assertTrue(self.store.should_block(f"https://{target}/", f"https://{page}/"))
                self.assertFalse(self.store.should_block(f"https://cdn.{target}/", f"https://www.{target}/"))

    def test_third_party_distinguishes_nontransitional_sites_in_both_spellings(self):
        self.store.set_custom("/pixel/$third-party")
        for left, right in _IDNA_SITE_PAIRS:
            for site, other in ((left, right), (right, left)):
                for request in site:
                    url = f"https://cdn.{request}.test/pixel/"
                    for same_page, other_page in zip(site, other):
                        with self.subTest(request=request, same_page=same_page, other_page=other_page):
                            self.assertFalse(self.store.should_block(url, f"https://www.{same_page}.test/"))
                            self.assertTrue(self.store.should_block(url, f"https://www.{other_page}.test/"))

    def test_first_and_third_party_agree_on_site_boundaries(self):
        self.store.set_custom("/pixel/$third-party\n/local/$first-party")
        for request, page, third in (
            ("a.ck", "b.ck", True),
            ("cdn.a.ck", "shop.a.ck", True),
            ("cdn.www.ck", "shop.www.ck", False),
            ("cdn.city.kawasaki.jp", "city.kawasaki.jp", False),
            ("cdn.one.github.io", "two.github.io", True),
            ("cdn.bücher.de", "XN--BCHER-KVA.DE.", False),
            ("192.0.2.1", "198.51.2.1", True),
            ("[2001:db8::1]", "[2001:0DB8::1]", False),
            ("[2001:db8::1]", "[2001:db8::2]", True),
        ):
            with self.subTest(request=request, page=page):
                url = f"https://{page}/"
                self.assertEqual(self.store.should_block(f"https://{request}/pixel/", url), third)
                self.assertEqual(self.store.should_block(f"https://{request}/local/", url), not third)

        self.store.set_custom("||xn--bcher-kva.de^$first-party")
        self.assertTrue(self.store.should_block("https://cdn.bücher.de/", "https://xn--bcher-kva.de/"))

    def test_builtin_only_uses_the_same_site_boundaries(self):
        with mock.patch.object(browser_store, "BLOCKED_AD_DOMAINS", frozenset({"ads.co.ke", "www.ck"})):
            self.assertTrue(self.store.should_block("https://ads.co.ke/", "https://news.co.ke/"))
            self.assertFalse(self.store.should_block("https://cdn.ads.co.ke/", "https://ads.co.ke/"))
            self.assertFalse(self.store.should_block("https://cdn.www.ck/", "https://www.ck/"))

    def test_page_exceptions_with_network_types_apply_in_both_indexes(self):
        self.store.import_text("Block", "||cdn.example.com^\n##.generic\ncdn.example.com##.specific")
        url = "https://cdn.example.com/file"
        page = "https://news.example.org/"
        for option in ("elemhide", "document", "generichide"):
            with self.subTest(option=option):
                state = self.store.set_custom(f"@@||cdn.example.com^$script,{option}")
                self.assertEqual(state["totals"]["network_rules"], 2)
                self.assertFalse(self.store.should_block(url, page, "script"))
                self.assertTrue(self.store.should_block(url, page, "image"))
                css = self.store.cosmetic_css_for_host(url)
                self.assertEqual(css, ".specific { display: none !important; }" if option == "generichide" else "")
        self.store.set_custom("@@||cdn.example.com^$elemhide")
        self.assertTrue(self.store.should_block(url, page, "script"))
        self.assertEqual(self.store.cosmetic_css_for_host(url), "")

    def test_paths_anchors_separators_and_regex_rejection(self):
        result = self.store.set_custom("""||ex.test/ads/*/banner^
            /adbanner/
            |https://exact.test/pixel|
            *promo=ad*slot*
            @@||ex.test/ads/safe/*
            /^(a+)+$/
            /(ads|bad).*/
            /[a-z]+/
            /foo.*bar/
        """ + "*a" * 100 + "\n" + "x" * 3000)
        self.assertEqual(result["totals"], {"network_rules": 5, "cosmetic_rules": 0, "ignored_rules": 6})
        for url in ("https://x.ex.test/ads/foo/banner?ok", "https://x.test/AdBanner/1",
                    "https://exact.test/pixel", "https://x.test/a?promo=ads&slot=5"):
            self.assertTrue(self.store.should_block(url), url)
        for url in ("https://x.ex.test/p/ads/foo/banner", "https://notex.test/ads/foo/banner",
                    "https://ex.test/ads/x/banners", "https://ex.test/ads/safe/banner",
                    "https://exact.test/pixel2", "https://else.test/?https://exact.test/pixel",
                    "https://x.test/" + "a" * 8000):
            self.assertFalse(self.store.should_block(url), url)
        self.store.set_custom("adslot\n|https://cdn.org/tracker/*/pixel|")
        self.assertTrue(self.store.should_block("https://test.org/path?x=adslot"))
        self.assertTrue(self.store.should_block("https://cdn.org/tracker/123/pixel"))
        self.assertFalse(self.store.should_block("https://cdn.org/tracker/123/pixel/"))

    def test_merged_token_scan_preserves_embedded_matches_and_cross_list_exceptions(self):
        store = self.store
        for i in range(4):
            store.import_text(f"List {i}", f"/adslot{i}/\n@@/allowed{i}/\n##.ad{i}\n"
                              + "\n".join(f"inline{i}{n:03}" for n in range(10)))
        store.set_custom("adcode\n@@/trusted/\nexample.org#@#.ad2")
        check = store.should_block
        page = "https://example.org/"
        url = "https://cdn.org/path/" + "a" * 1500
        requests = store._snapshot.compiled.requests
        with mock.patch.object(requests, "tokens", wraps=requests.tokens) as scan, \
                mock.patch.object(filters, "_registrable_base", wraps=filters._registrable_base) as base, \
                mock.patch.object(filters, "urlsplit", wraps=filters.urlsplit) as parse:
            self.assertFalse(check(url, page))
            scan.assert_called_once_with(url)
            self.assertEqual(base.call_count, 2)
            self.assertEqual(parse.call_count, 2)
        self.assertTrue(check(url + "inline3008tail", page))
        self.assertTrue(check(url + "adcode99", page))
        self.assertTrue(check(url + "/adslot1/", page))
        self.assertFalse(check(url + "/adslot1/allowed3/", page))
        self.assertFalse(check(url + "/adslot1/trusted/", page))
        self.assertNotIn(".ad2", store.cosmetic_css_for_host(page))
        store.toggle(store.state()["lists"][3]["id"], False)
        self.assertFalse(check(url + "inline3008tail", page))
        self.assertTrue(check(url + "/adslot1/allowed3/", page))
        self.assertNotIn(".ad3", store.cosmetic_css_for_host(page))

    def test_partial_words_match_at_every_chunk_alignment(self):
        for length in range(2, 10):
            words = [str(i) + "x" * (length - 2) for i in range(20, 40)]
            self.store.set_custom("\n".join(words))
            for offset in range(5):
                prefix = "https://example.org/" + "z" * offset
                with self.subTest(length=length, offset=offset):
                    self.assertTrue(self.store.should_block(prefix + words[-1] + "tail"))
                    self.assertFalse(self.store.should_block(prefix + "19" + "x" * length))

    def test_cosmetic_child_combinators_and_unsafe_sequences(self):
        unsafe = ["</style><script>", ".x{display:block}", "url(https://example.org)", ".x\\y",
                  ".x\t.y", ".x/*comment*/", "[title='missing]", ":not(.x", "javascript:alert(1)"]
        result = self.store.set_custom("##div.feed > .ad-banner\n##a>b\n" + "\n".join("##" + s for s in unsafe))
        self.assertEqual(result["totals"]["ignored_rules"], len(unsafe))
        self.assertEqual(self.store.cosmetic_css_for_host("test.org"),
                         "div.feed > .ad-banner, a>b { display: none !important; }")

    def test_cosmetics_exclusions_injection_and_caps(self):
        ignored = ["##.x{color:red}", "##</style>", "##.x;", "##@import", "##expression(1)",
                   "##a[href='javascript:x']", "##url (abc)", "##a[href='bad]", "##[a", "##:not(.x",
                   "##" + "a" * 301, "##.a/*", "test.org#$#body", "test.org#?#.x", "#@$#abc",
                   "##+js(alert)", "##:has-text(ad)", "##:style(color)"]
        result = self.store.import_text("Cosmetic", "\n".join([
            "##.common", "foo.org,bar.org##.specific", "~foo.org##.skip", "##[aria-label=\"ad\"]",
            "foo.org#@#.common", "bar.org##.global-except", "#@#.global-except", *ignored,
        ]))
        self.assertEqual(result["totals"], {"network_rules": 0, "cosmetic_rules": 7, "ignored_rules": len(ignored)})
        css = self.store.cosmetic_css_for_host
        self.assertEqual(css("x.foo.org"), '.specific, [aria-label="ad"] { display: none !important; }')
        self.assertIn(".skip", css("bar.org"))
        self.assertNotIn(".global-except", css("bar.org"))
        self.store.set_custom("@@||foo.org^$elemhide\n@@||bar.org^$document\n||tracker.example^")
        self.assertEqual(css("foo.org"), "")
        self.assertEqual(css("www.bar.org"), "")
        self.assertTrue(self.store.should_block("https://tracker.example", "https://foo.org/"))
        self.store.set_custom("\n".join(f"##.ad{i}" for i in range(1000)))
        self.assertLessEqual(css("a.test").count(", ") + 1, filters.MAX_GENERIC_SELECTORS)
        self.store.import_text("Large", "\n".join(f"a.test##.slot{i}" + "a" * 199 for i in range(500)))
        self.assertLessEqual(len(css("a.test").encode()), filters.MAX_CSS_BYTES)
        self.assertIn(".slot0", css("a.test"))

    def test_bounds_binary_html_empty_and_bad_ids(self):
        for value in ("hello world", "! title: empty", "# comment", "##:style(x)", "<!DOCTYPE html>\n||a.org^",
                      "  <HTML lang='en'>", "||a.org^\0", b"\xff\xfe", "x" * (filters.MAX_LIST_BYTES + 1)):
            with self.assertRaises(ValueError):
                self.store.import_text("Invalid", value)
        with self.assertRaises(ValueError):
            self.store.set_custom("ü" * (filters.MAX_CUSTOM_BYTES // 2 + 1))
        for value in ("../unsafe", "NUL", "", "A" * 24, 123, None, "f" * 24 + ".txt"):
            with self.assertRaises(ValueError):
                self.store.remove(value)
        self.assertFalse(self.store.path.exists())
        with mock.patch.object(filters, "MAX_ACTIVE_RULES", 2):
            entry = self.store.import_text("One", "||ads.org^\n##.sponsor")["lists"][0]
            with self.assertRaises(ValueError):
                self.store.set_custom("##.extra")
            self.store.toggle(entry["id"], False)
            self.store.set_custom("##.extra")
            with self.assertRaises(ValueError):
                self.store.toggle(entry["id"], True)
            self.assertEqual(self.store.summary()["active_rule_count"], 1)
        for i in range(1, filters.MAX_LISTS):
            self.store.import_text(str(i), "||ads.org^")
        with mock.patch.object(filters, "_fetch") as fetch, self.assertRaises(ValueError):
            self.store.add_url("https://test.org/list.txt")
        fetch.assert_not_called()

    def test_atomic_writes_reopen_disabled_and_remove(self):
        store = self.store
        item = store.import_text("Imported", "\ufeff||ads.example^")["lists"][0]
        cache = store.folder / (item["id"] + ".txt")
        self.assertEqual(cache.read_text(), "||ads.example^")
        store.set_builtin(False)
        store.set_custom("##.custom")
        store.toggle(item["id"], False)
        before = store.path.read_bytes()
        with mock.patch.object(os, "replace", side_effect=OSError("full disk")), self.assertRaises(OSError):
            store.set_custom("##.changed")
        self.assertEqual(store.path.read_bytes(), before)
        self.assertEqual(store.state()["custom_rules"], "##.custom")
        self.assertFalse(list(self.root.rglob("*.tmp")))
        reopened = BrowserFilterStore(self.root)
        self.assertFalse(reopened.state()["builtin_enabled"])
        self.assertEqual(reopened.state()["lists"][0]["network_rules"], 1)
        self.assertFalse(reopened.should_block("https://ads.example"))
        reopened.toggle(item["id"], True)
        self.assertTrue(reopened.should_block("https://ads.example"))
        reopened.remove(item["id"])
        self.assertFalse(cache.exists())
        self.assertEqual(BrowserFilterStore(self.root).state()["lists"], [])
        store.path.write_text(json.dumps({"lists": [{"id": "../../other", "enabled": True}]}))
        self.assertFalse(BrowserFilterStore(self.root).state()["lists"])

    def test_url_normalization_title_refresh_and_no_automatic_download(self):
        github = "https://github.com/owner/repo/blob/main/sub/list.txt?raw=1#L1"
        raw = "https://raw.githubusercontent.com/owner/repo/main/sub/list.txt"
        self.assertEqual(normalize_filter_url(github), raw)
        for url in ("https://github.com/FutaGuard/LowTechFilter", "https://github.com/FutaGuard/LowTechFilter/",
                    "FutaGuard/LowTechFilter"):
            self.assertEqual(normalize_filter_url(url), "https://filter.futa.gg/filter.txt")
        with mock.patch.object(filters, "_fetch", return_value=b"\xef\xbb\xbf! Title: Ad list\n||ad.test^") as fetch:
            self.assertEqual(len(self.store.state()["presets"]), 4)
            item = self.store.add_url(github)["lists"][0]
            self.assertEqual(item["title"], "Ad list")
            self.assertEqual(item["url"], raw)
            with self.assertRaises(ValueError):
                self.store.add_url(raw)
            reopened = BrowserFilterStore(self.root)
            fetch.assert_called_once_with(raw)
            reopened.toggle(item["id"], False)
            reopened.refresh()
            fetch.assert_called_once_with(raw)
            fetch.return_value = b"||new.test^"
            reopened.refresh(item["id"])
            self.assertFalse(reopened.should_block("https://new.test/"))
            reopened.toggle(item["id"], True)
            self.assertTrue(reopened.should_block("https://new.test/"))
            fetch.side_effect = FilterFetchError("Connection failed.")
            with self.assertRaises(FilterFetchError):
                reopened.refresh()
            self.assertTrue(BrowserFilterStore(self.root).should_block("https://new.test/"))

    def test_matchers_do_not_wait_for_downloads(self):
        self.store.set_custom("||old.test^")
        started, resume = threading.Event(), threading.Event()

        def fetch(_url):
            started.set()
            resume.wait(3)
            return b"||new.test^"

        with mock.patch.object(filters, "_fetch", side_effect=fetch):
            worker = threading.Thread(target=self.store.add_url, args=("https://example.org/list",))
            worker.start()
            try:
                self.assertTrue(started.wait(1))
                self.assertTrue(self.store.should_block("https://old.test/"))
                self.assertFalse(self.store.should_block("https://new.test/"))
                self.assertEqual(self.store.summary()["filter_list_count"], 0)
            finally:
                resume.set()
                worker.join(3)
        self.assertTrue(self.store.should_block("https://new.test/"))

    def test_add_and_refresh_allow_concurrent_writes_and_preserve_toggles(self):
        store = self.store
        with mock.patch.object(filters, "_fetch", return_value=b"||old.test^"):
            item = store.add_url("https://example.org/one")["lists"][0]
        started, resume = threading.Event(), threading.Event()

        def slow(_url):
            started.set()
            resume.wait(3)
            return b"||download.test^"

        def edit(enabled):
            store.toggle(item["id"], enabled)
            store.set_custom(f"##.custom-{enabled}")
            return store.state()

        with ThreadPoolExecutor(max_workers=2) as pool, mock.patch.object(filters, "_fetch", side_effect=slow):
            for operation, arg, enabled in ((store.add_url, "https://example.org/two", False),
                                            (store.refresh, item["id"], True),
                                            (store.refresh, item["id"], False)):
                started.clear()
                resume.clear()
                download = pool.submit(operation, arg)
                try:
                    self.assertTrue(started.wait(1))
                    changed = pool.submit(edit, enabled).result(timeout=1)
                    self.assertEqual(changed["lists"][0]["enabled"], enabled)
                    self.assertFalse(download.done())
                finally:
                    resume.set()
                result = download.result(timeout=3)
                self.assertEqual(result["custom_rules"], changed["custom_rules"])
                self.assertEqual(result["lists"][0]["enabled"], enabled)
                self.assertEqual(len(result["lists"]), 2)
        self.assertEqual(BrowserFilterStore(self.root).state(), store.state())

    def test_download_rechecks_duplicate_capacity_and_removal_before_commit(self):
        store = self.store
        url = "https://example.org/list"

        def add_first(_url):
            with mock.patch.object(filters, "_fetch", return_value=b"||first.test^"):
                store.add_url(url)
            return b"||late.test^"

        with mock.patch.object(filters, "_fetch", side_effect=add_first), self.assertRaisesRegex(ValueError, "already"):
            store.add_url(url)
        item = store.state()["lists"][0]
        self.assertTrue(store.should_block("https://first.test"))
        self.assertFalse(store.should_block("https://late.test"))

        def remove_first(_url):
            store.remove(item["id"])
            return b"||late.test^"

        with mock.patch.object(filters, "_fetch", side_effect=remove_first), self.assertRaisesRegex(ValueError, "not found"):
            store.refresh(item["id"])
        self.assertEqual(store.state()["lists"], [])
        self.assertFalse((store.folder / (item["id"] + ".txt")).exists())

        def fill_first(_url):
            store.import_text("Local", "||local.test^")
            return b"||late.test^"

        with mock.patch.object(filters, "MAX_LISTS", 1), mock.patch.object(filters, "_fetch", side_effect=fill_first):
            with self.assertRaisesRegex(ValueError, "filter lists"):
                store.add_url(url)
        self.assertEqual(len(store.state()["lists"]), 1)

    def test_stalled_dns_expires_with_download_deadline(self):
        started, resume = threading.Event(), threading.Event()

        def stalled(*args, **kwargs):
            started.set()
            resume.wait(3)
            return []

        with mock.patch.object(filters, "FETCH_SECONDS", 0.15), mock.patch("socket.getaddrinfo", side_effect=stalled):
            start = time.monotonic()
            try:
                with self.assertRaisesRegex(FilterFetchError, "timed out"):
                    self.store.add_url("https://example.org/list")
                self.assertTrue(started.is_set())
                self.assertLess(time.monotonic() - start, 1)
                self.assertFalse(self.store.state()["lists"])
            finally:
                resume.set()

    def test_refresh_keeps_newer_download_and_skips_newly_disabled_batch_target(self):
        store = self.store
        with mock.patch.object(filters, "_fetch", return_value=b"||old.test^"):
            first = store.add_url("https://example.org/one")["lists"][0]
            second = store.add_url("https://example.org/two")["lists"][1]

        def other_writes(_url):
            store.toggle(second["id"], False)
            with mock.patch.object(filters, "_fetch", return_value=b"||newer.test^"):
                store.refresh(first["id"])
            return b"||late.test^"

        with mock.patch.object(filters, "_fetch", side_effect=other_writes) as fetch:
            store.refresh()
        fetch.assert_called_once_with(first["url"])
        self.assertTrue(store.should_block("https://newer.test"))
        self.assertFalse(store.should_block("https://late.test"))
        self.assertFalse(store.state()["lists"][1]["enabled"])

    def test_public_only_initial_url_dns_and_redirect(self):
        for url in ("ftp://example.org/list", "file:///etc/hosts", "https://name:pass@example.org/",
                    "http://localhost/", "http://127.1/", "http://10.0.0.1/", "http://[::]/",
                    "http://192.168.1.1/", "http://169.254.169.254/", "http://0.0.0.0/"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                self.store.add_url(url)

        def resolve(host, port, **kwargs):
            ip = "8.8.8.8" if host == "public.example" else "192.168.1.2"
            return [(socket.AF_INET, socket.SOCK_STREAM, 0, "", (ip, port))]

        with mock.patch("socket.getaddrinfo", side_effect=resolve) as dns, \
                mock.patch("worldmedia_media._PinnedHTTPConnection") as dial:
            with self.assertRaises(ValueError):
                self.store.add_url("http://private.example/")
            dial.assert_not_called()
            response = dial.return_value.getresponse.return_value
            response.status = 302
            response.getheader.return_value = "http://private.example/list"
            with self.assertRaises(ValueError):
                self.store.add_url("http://public.example/list")
            dial.assert_called_once()
            self.assertEqual([call.args[0] for call in dns.call_args_list],
                             ["private.example", "public.example", "private.example"])
            response.close.assert_called_once()

    def test_bounded_fetch_closes_on_size_html_and_http_failures(self):
        with mock.patch.object(filters.SafeConnector, "open") as opened:
            upstream = opened.return_value
            response = upstream.response
            response.status = 200
            response.length = None
            response.getheader.return_value = "text/plain"
            upstream.iter_chunks.return_value = [b"A" * filters.MAX_LIST_BYTES, b"B"]
            with self.assertRaisesRegex(ValueError, "5 MiB"):
                self.store.add_url("https://example.org/list")
            upstream.close.assert_called_once()
            self.assertLessEqual(opened.call_args.kwargs["time_left"](), 20)
            response.getheader.return_value = "text/html"
            with self.assertRaisesRegex(ValueError, "HTML"):
                self.store.add_url("https://example.org/list")
            response.status = 404
            with self.assertRaisesRegex(FilterFetchError, "404"):
                self.store.add_url("https://example.org/list")
            opened.side_effect = TimeoutError()
            with self.assertRaises(FilterFetchError):
                self.store.add_url("https://example.org/list")
            self.assertEqual(self.store.state()["lists"], [])

    def test_live_host_resource_types_local_protection_and_css_lifecycle(self):
        host = NativeBrowserHost(self.root / "webview", filters=self.store)
        self.store.set_custom("||ad.test^$script,subdocument\n##.ad-slot\n@@||allow.org^$document")
        core = host._core = mock.Mock(Source="https://watch.org/", DocumentTitle="Watch")
        core.Environment.CreateWebResourceResponse.side_effect = lambda _, status, *args: status
        self.enterContext(mock.patch.object(host, "_run_on_ui", side_effect=lambda fn: fn()))
        self.enterContext(mock.patch.object(host, "_refresh_media_meta_on_ui"))
        self.enterContext(mock.patch.object(host, "_push_eq_on_ui"))
        host._on_navigation_completed(core, None)
        self.assertIn(".ad-slot", core.ExecuteScriptAsync.call_args.args[0])

        def request(context, dest="", url="https://ad.test/"):
            headers = SimpleNamespace(GetHeader=lambda name: dest)
            args = SimpleNamespace(Request=SimpleNamespace(Uri=url, Headers=headers), ResourceContext=context,
                                   Response=None)
            host._on_web_resource_requested(core, args)
            return args.Response

        self.assertIsNone(request("Document", "document"))
        self.assertIsNone(request(1, "document"))
        self.assertEqual(request(6), 204)
        self.assertIsNone(request("Document"))
        self.assertEqual(request("Document", "iframe"), 204)
        self.assertEqual(request("Script"), 204)
        self.assertIsNone(request("Image"))
        self.assertEqual(host.state()["blocked_count"], 3)
        self.assertEqual(host.state()["active_rule_count"], 3)
        for kind in ("Script", "Image", "Stylesheet", "XmlHttpRequest", "Media", "Font", "Ping", "Websocket"):
            self.assertEqual(host._resource_type(SimpleNamespace(ResourceContext=kind)), kind.lower())
        self.assertEqual(host._resource_type(SimpleNamespace(ResourceContext="Fetch")), "xmlhttprequest")
        host.set_adblock(False)
        self.assertIn(')("")', core.ExecuteScriptAsync.call_args.args[0])
        self.assertIsNone(request("Script"))
        self.assertEqual(request("Script", url="http://127.0.0.1/"), 403)
        host.set_adblock(True)
        self.assertIn(".ad-slot", core.ExecuteScriptAsync.call_args.args[0])
        core.Source = "https://allow.org/"
        host._on_source_changed(core, None)
        self.assertIn(')("")', core.ExecuteScriptAsync.call_args.args[0])
        self.assertIsNone(request("Script"))


class FilterHttpTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.store = BrowserFilterStore(root)
        self.host = NativeBrowserHost(root / "webview", filters=self.store)
        self.enterContext(mock.patch.multiple(server, BROWSER_FILTERS=self.store, BROWSER_HOST=self.host, _rate_log={}))
        self.changed = self.enterContext(mock.patch.object(self.host, "filters_changed", wraps=self.host.filters_changed))
        httpd = server.ThreadingServer(("127.0.0.1", 0), server.WorldMediaHandler)
        self.port = httpd.server_port
        self.headers = {"X-WorldMedia-Token": server.SESSION_TOKEN, "Origin": f"http://127.0.0.1:{self.port}",
                        "Content-Type": "application/json"}
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)

    def request(self, action="", body=None, *, method=None, status=200, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        path = "/api/v1/browser/filters" + ("/" + action if action else "")
        try:
            conn.request(method or ("POST" if body is not None else "GET"), path,
                         body=json.dumps(body).encode() if body is not None else None,
                         headers=self.headers if headers is None else headers)
            response = conn.getresponse()
            payload = json.loads(response.read())
            self.assertEqual(response.status, status, payload)
            return payload["data" if status == 200 else "error"]
        finally:
            conn.close()

    def test_authenticated_crud_and_updates(self):
        data = self.request()
        self.assertEqual(set(data), {"builtin_enabled", "lists", "custom_rules", "presets", "totals"})
        self.assertTrue(data["builtin_enabled"])
        with mock.patch.object(filters, "_fetch", return_value=b"! Title: Started\n||public.org^") as fetch:
            item = self.request("add-url", {"url": data["presets"][0]["url"]})["lists"][0]
            self.assertEqual(item["title"], "Started")
            local = self.request("import-text", {"title": "Hosts", "content": "! data\n" * 11000 + "0.0.0.0 ad.org"})
            self.assertEqual(local["totals"]["network_rules"], 2)
            self.request("toggle", {"id": item["id"], "enabled": False})
            self.request("refresh", {})
            self.assertEqual(fetch.call_count, 1)
            self.request("refresh", {"id": item["id"]})
            self.request("toggle", {"id": item["id"], "enabled": True})
            self.request("refresh", {})
            self.assertEqual(fetch.call_count, 3)
            self.request("toggle", {"builtin_enabled": False})
            self.request("custom", {"content": "##.example"})
            self.assertEqual(self.host.state()["active_rule_count"], 3)
            self.assertEqual(self.host.state()["filter_list_count"], 2)
            self.request("remove", {"id": item["id"]})
            self.assertEqual(self.changed.call_count, 10)
            self.assertEqual(len(self.request()["lists"]), 1)
            self.assertFalse(self.request()["builtin_enabled"])

    def test_locked_cache_does_not_fail_committed_removal_or_skip_live_update(self):
        item = self.request("import-text", {"title": "Local", "content": "##.ad"})["lists"][0]
        cache = self.store.folder / (item["id"] + ".txt")
        unlink = Path.unlink

        def fail_cache(path, **kwargs):
            if path == cache:
                raise PermissionError("in use")
            unlink(path, **kwargs)

        self.changed.reset_mock()
        with mock.patch.object(Path, "unlink", fail_cache):
            self.assertEqual(self.request("remove", {"id": item["id"]})["lists"], [])
        self.changed.assert_called_once()
        self.assertTrue(cache.exists())
        self.assertEqual(self.store.cosmetic_css_for_host("example.org"), "")
        self.assertEqual(BrowserFilterStore(self.store.path.parent).state()["lists"], [])

    def test_validation_csrf_methods_and_download_failure(self):
        self.request(headers={}, status=403)
        self.request("custom", {"content": ""}, headers={**self.headers, "Origin": "https://other.org"}, status=403)
        self.request(body={}, status=405)
        for action, body in (("add-url", {"url": "http://localhost/"}), ("import-text", {"content": ""}),
                             ("toggle", {"builtin_enabled": "false"}), ("refresh", {"id": None}),
                             ("remove", {"id": "../../"}), ("custom", {"content": [], "extra": 1})):
            self.request(action, status=405)
            error = self.request(action, body, status=400)
            self.assertEqual(error["code"], "INVALID_BROWSER_FILTER")
        with mock.patch.object(filters, "_fetch", side_effect=FilterFetchError("List is offline.")):
            error = self.request("add-url", {"url": "https://example.org/list"}, status=502)
            self.assertEqual(error["code"], "FILTER_DOWNLOAD_FAILED")
        self.assertFalse(self.request()["lists"])
