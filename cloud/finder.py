"""Google Places search with the original bot's website/contact extraction."""
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import os
import time
import ipaddress
from pathlib import Path
import socket
from urllib.parse import urljoin, urlparse
import re

# Sites that host pages for many unrelated businesses: compare the full link there, not just the domain.
SHARED_SITES = ('linkedin.com','facebook.com','faceboook.com','fb.com','instagram.com','linktr.ee','wa.me','whatsapp.com',
    'youtube.com','twitter.com','x.com','google.com','goo.gl','g.page','bit.ly','tinyurl.com','justdial.com','indiamart.com',
    'sulekha.com','practo.com','lybrate.com','zomato.com','swiggy.com','thrivenow.in','magicbricks.com','99acres.com','housing.com')

# Big chains Yash does not want as leads; no branch of these is ever saved.
BLOCKED_SITES = ('davaindia.com','lalpathlabs.com')


def is_blocked(url):
    host = website_key(url).split('/')[0]
    return any(host == site or host.endswith('.' + site) for site in BLOCKED_SITES)


def website_key(url):
    """One name for a website however it is written (http/https, www, trailing slash, inner pages)."""
    raw = str(url or '').strip()
    if not raw:
        return ''
    try:
        parts = urlparse(raw if '://' in raw else 'http://' + raw)
        host = (parts.hostname or '').lower().rstrip('.')
    except ValueError:
        return ''
    host = host[4:] if host.startswith('www.') else host
    shared = next((site for site in SHARED_SITES if host == site or host.endswith('.' + site)), '')
    if not shared:
        return host
    path = parts.path.rstrip('/').lower()
    page = path + ('?' + parts.query.lower() if 'id=' in parts.query.lower() else '')
    return shared + page if page else ''


def lead_keys(business, website, phone, place_id):
    """(match, remember): a lead is a duplicate when any of its match keys was remembered earlier.
    Same website + same number is a duplicate. Same website + a different number is kept (another branch or person).
    Same website with no number adds nothing new, so it is a duplicate too."""
    name = str(business or '').strip().casefold()
    site = website_key(website)
    number = re.sub(r'\D', '', str(phone or ''))[-10:]
    number = number if len(number) >= 8 else ''
    match = set()
    if str(place_id or '').strip():
        match.add(('place', str(place_id).strip()))
    if name and number:
        match.add(('phone', name, number))
    if site:
        match.add(('site', site, number) if number else ('site', site))
    match = match or {('business', name, str(website or '').strip().casefold())}
    return match, match | ({('site', site)} if site else set())


class SearchCancelled(Exception):
    pass


def public_url(url):
    parsed = urlparse(url)
    if parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('Only public HTTP(S) business websites can be inspected.')
    if parsed.port not in (None, 80, 443):
        raise ValueError('Nonstandard website port is not supported.')
    addresses = socket.getaddrinfo(parsed.hostname, parsed.port or (443 if parsed.scheme == 'https' else 80), type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
        raise ValueError('Private/local website addresses are not allowed.')
    return url


class WebsiteRequests:
    def __init__(self, session, requests, cancelled):
        self.session, self.exceptions, self.cancelled = session, requests.exceptions, cancelled

    def get(self, url, **kwargs):
        kwargs.pop('allow_redirects', None)
        kwargs['timeout'] = (5, 12)
        for _ in range(5):
            if self.cancelled.is_set():
                raise SearchCancelled()
            public_url(url)
            response = self.session.get(url, allow_redirects=False, stream=True, **kwargs)
            if response.is_redirect:
                location = response.headers.get('Location', '')
                response.close()
                url = urljoin(url, location)
                continue
            try:
                chunks, size = [], 0
                for chunk in response.iter_content(65536):
                    if self.cancelled.is_set():
                        raise SearchCancelled()
                    size += len(chunk)
                    if size > 2_000_000:
                        raise ValueError('Website is too large to inspect.')
                    chunks.append(chunk)
                response._content = b''.join(chunks)
                response._content_consumed = True
                return response
            finally:
                response.close()
        raise ValueError('Too many website redirects.')


class Finder:
    def __init__(self, key, config, cancelled, reserve):
        import requests
        self.requests = requests
        self.session = requests.Session()
        self.session.trust_env = False
        adapter = requests.adapters.HTTPAdapter(pool_connections=32, pool_maxsize=32)
        self.session.mount('http://', adapter)
        self.session.mount('https://', adapter)
        self.workers = max(1, min(16, int(os.environ.get('CHECK_WORKERS', '8'))))
        self.key, self.config, self.cancelled, self.reserve = key, config, cancelled, reserve
        spec = importlib.util.spec_from_file_location('crm_bot_engine', Path(__file__).with_name('bot_engine.py'))
        self.bot = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.bot)
        self.bot.CITY = config['city']
        self.bot.ONLY_SAVE_PROBLEMS = set(config['problems'])
        self.bot.requests = WebsiteRequests(self.session, requests, cancelled)

    def search(self, profession, area):
        token = None
        for page in range(self.config.get('pages', 1)):
            if self.cancelled.is_set():
                raise SearchCancelled()
            self.reserve()
            body = {'textQuery': f'{profession} in {area}, {self.config["city"]}',
                    'pageSize': self.config['max_results'], 'languageCode': 'en', 'regionCode': self.config['region']}
            if token:
                body['pageToken'] = token
            response = None
            for attempt in range(3):
                if attempt:
                    time.sleep(6 * attempt)
                    self.reserve()  # a retry may be billed too, so it counts against the quota
                try:
                    response = self.session.post('https://places.googleapis.com/v1/places:searchText',
                        headers={'X-Goog-Api-Key': self.key, 'X-Goog-FieldMask':
                        'nextPageToken,places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.businessStatus,places.userRatingCount'},
                    json=body, timeout=(5, 25))
                except self.requests.RequestException:
                    response = None
                    continue
                if response.status_code in (429, 500, 502, 503, 504):
                    continue
                break
            if response is None:
                raise ValueError('Google Places could not be reached after 3 tries. The search stopped.') from None
            if not response.ok:
                raise ValueError(f'Google Places returned HTTP {response.status_code}. Check Places API enablement, key restrictions, billing and quota.')
            data = response.json()
            # Check this page's websites side by side instead of one after another (results keep Google's order).
            places = data.get('places', [])
            if self.cancelled.is_set():
                raise SearchCancelled()
            with ThreadPoolExecutor(max_workers=self.workers) as pool:
                futures = [pool.submit(self.bot.make_row, place, area, profession) for place in places]
                for future in futures:
                    row = future.result()
                    if row:
                        yield dict(zip(self.bot.SHEET_HEADERS, row))
            token = data.get('nextPageToken')
            if not token:
                break

    def close(self):
        self.session.close()
