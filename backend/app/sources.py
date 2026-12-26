"""Confirm verbatim text on public pages before enabling a citation."""

import os
import ipaddress
import re
import socket
import ssl
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from html.parser import HTMLParser
from http.client import HTTPSConnection
from urllib.parse import urlsplit, urljoin
import certifi


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hidden = 0
        self.text = []
        self.article = []
        self.main = []
        self.section = {"article": 0, "main": 0}
        self.chrome = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "template", "svg"):
            self.hidden += 1
        if tag in self.section:
            self.section[tag] += 1
        if tag in ("nav", "footer", "aside", "form"):
            self.chrome += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "template", "svg"):
            self.hidden = max(0, self.hidden - 1)
        if tag in self.section:
            self.section[tag] = max(0, self.section[tag] - 1)
        if tag in ("nav", "footer", "aside", "form"):
            self.chrome = max(0, self.chrome - 1)

    def handle_data(self, data):
        if not self.hidden and not self.chrome:
            self.text.append(data)
            if self.section["article"]:
                self.article.append(data)
            if self.section["main"]:
                self.main.append(data)

    def body(self):
        for group in (self.article, self.main, self.text):
            result = "\n".join(t.strip() for t in group if t.strip())
            if len(result) >= 120 or group is self.text:
                return result
        return ""


def normalized(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s)).translate(
        str.maketrans("’‘“”", "''\"\"")
    )


def read_page(url, *, extract=False):
    try:
        for _ in range(4):
            u = urlsplit(url)
            h = u.hostname or ""
            if (
                u.scheme != "https"
                or u.port not in (443, None)
                or u.username is not None
                or not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", h)
                or h.endswith((".local", ".lan", ".internal", ".localhost"))
            ):
                return ""
            ip = ipaddress.ip_address(socket.gethostbyname(h))
            # This Mac's DNS proxy uses RFC 2544 virtual addresses for public hosts.
            if (
                not ip.is_global
                and (
                    os.getenv("STUDIO_PUBLIC_ORIGIN")
                    or ip not in ipaddress.ip_network("198.18.0.0/15")
                )
            ) or ip.is_multicast:
                return ""
            c = HTTPSConnection(
                h, timeout=8, context=ssl.create_default_context(cafile=certifi.where())
            )
            c._create_connection = lambda addr, *a, ip=ip, **kw: (
                socket.create_connection((str(ip), 443), 8)
            )
            try:
                c.request(
                    "GET",
                    (u.path or "/") + ("?" + u.query if u.query else ""),
                    headers={
                        "User-Agent": "Mozilla/5.0 (compatible; ScienceStudio/1.0)"
                    },
                )
                res = c.getresponse()
                if res.status in (301, 302, 303, 307, 308):
                    url = urljoin(url, res.getheader("Location") or "")
                    continue
                if res.status != 200 or res.headers.get_content_type() not in (
                    "text/html",
                    "text/plain",
                ):
                    return ""
                body = res.read(3_000_000).decode(
                    res.headers.get_content_charset() or "utf-8", errors="ignore"
                )
                if res.headers.get_content_type() == "text/plain":
                    return body if extract else normalized(body)
                parser = Text()
                parser.feed(body)
                if extract:
                    return parser.body()
                return normalized(" ".join(parser.text))
            finally:
                c.close()
    except Exception:
        pass
    return ""


def verify(findings):
    urls = list(dict.fromkeys(s["url"] for f in findings for s in f["sources"][:2]))[
        :24
    ]
    with ThreadPoolExecutor(max_workers=6) as pool:
        pages = dict(zip(urls, pool.map(read_page, urls)))
    for f in findings:
        f["checked"] = str(date.today())
        f["sources"] = f["sources"][:2]
        for s in f["sources"]:
            quote = normalized(s["quote"]).strip('"')
            s["verified"] = bool(
                s["title"]
                and s["locator"]
                and 10 <= len(quote) <= 240
                and quote in pages.get(s["url"], "")
            )
        if not any(s["verified"] for s in f["sources"]):
            f.update(
                status="未能核实",
                safe_claim="",
                boundary="没有在可读原文中匹配到引文，禁止作为事实写入。",
            )
        # A matched quote can support the inputs to a calculation without
        # stating its result. Don't preselect identified derivations.
        f["derived"] = bool(
            f["safe_claim"]
            and re.search(
                r"推算|推得|推导|计算得|求解得到|由.{1,18}可得|根据.{1,18}计算",
                f["boundary"],
            )
        )
        f["adopt"] = bool(
            f["status"] == "支持" and f["safe_claim"] and not f["derived"]
        )
    return findings
