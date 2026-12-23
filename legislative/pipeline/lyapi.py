"""LYAPI v2（ly.govapi.tw，openfun 維護的社群 API）的小客戶端，只用標準函式庫。

- 每秒最多 2 次請求（規格書 §2.5），失敗重試 3 次，指數退避
- 回應快取在 cache_dir（GitHub Actions 每次都是新環境，快取只在同一次執行內有用）
- 分頁欄位名稱還沒實測確認（M0），list_all() 同時認 page/total_page/total 幾種寫法
"""

import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = os.environ.get("LYAPI_BASE", "https://ly.govapi.tw/v2")
USER_AGENT = "kioo-legislative-observatory/0.1 (+https://github.com/kio0420/kioo)"
MIN_INTERVAL = 0.5


class ApiError(Exception):
    def __init__(self, url, status, body=""):
        super().__init__(f"{status} {url}")
        self.url, self.status, self.body = url, status, body


class Client:
    def __init__(self, base=BASE, cache_dir=None, timeout=60):
        self.base = base.rstrip("/")
        self.cache_dir = cache_dir
        self.timeout = timeout
        self._last = 0.0
        self.requests = 0

    def url(self, path, params=None):
        path = "/" + path.lstrip("/")
        quoted = urllib.parse.quote(path, safe="/:,")
        q = ""
        if params:
            q = "?" + urllib.parse.urlencode(params, doseq=True)
        return self.base + quoted + q

    def _cache_path(self, url):
        if not self.cache_dir:
            return None
        h = hashlib.sha256(url.encode()).hexdigest()[:24]
        return os.path.join(self.cache_dir, h + ".json")

    def get_raw(self, url, accept="application/json"):
        """回傳 (status, headers, bytes)。4xx 不重試，5xx 與連線錯誤重試。"""
        last_err = None
        for attempt in range(4):
            wait = MIN_INTERVAL - (time.monotonic() - self._last)
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()
            self.requests += 1
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": accept})
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    return resp.status, dict(resp.headers), resp.read()
            except urllib.error.HTTPError as e:
                body = e.read()
                if e.code < 500 and e.code != 429:
                    return e.code, dict(e.headers or {}), body
                last_err = e
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                last_err = e
            time.sleep(2 ** attempt)
        raise ApiError(url, getattr(last_err, "code", "network"), str(last_err))

    def get_json(self, path, params=None):
        url = path if path.startswith("http") else self.url(path, params)
        cp = self._cache_path(url)
        if cp and os.path.exists(cp):
            with open(cp, encoding="utf-8") as f:
                return json.load(f)
        status, _, body = self.get_raw(url)
        if status != 200:
            raise ApiError(url, status, body[:500].decode("utf-8", "replace"))
        data = json.loads(body.decode("utf-8"))
        if cp:
            os.makedirs(self.cache_dir, exist_ok=True)
            with open(cp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False)
        return data

    def list_all(self, path, params=None, key=None, limit=100, max_pages=1000):
        """逐頁抓完一個列表端點。key 是回應裡放資料的欄位（例：legislators），不給就自己猜。"""
        params = dict(params or {})
        items = []
        page = 1
        meta = {}
        while page <= max_pages:
            data = self.get_json(path, {**params, "page": page, "limit": limit})
            k = key or guess_list_key(data)
            batch = data.get(k, []) if k else []
            items.extend(batch)
            meta = {f: data.get(f) for f in ("total", "total_page", "page", "limit") if f in data}
            total_page = data.get("total_page")
            total = data.get("total")
            if not batch:
                break
            if total_page is not None and page >= int(total_page):
                break
            if total is not None and len(items) >= int(total):
                break
            if total_page is None and total is None and len(batch) < limit:
                break
            page += 1
        return items, meta


META_KEYS = {"filter", "sort", "field", "id_fields", "supported_filter_fields", "output_fields"}


def guess_list_key(data):
    """回應裡放資料的 list 欄位（LYAPI 用端點名稱，例：legislators、gazetteagendas）。
    id_fields、supported_filter_fields、output_fields 也是 list，要排除（M0 實測）。"""
    if not isinstance(data, dict):
        return None
    lists = [k for k, v in data.items() if isinstance(v, list) and k not in META_KEYS]
    return lists[0] if lists else None
