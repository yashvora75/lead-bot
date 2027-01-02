"""Website/contact extraction adapted from the existing lead finding bot. No credentials or sheet writes."""

import re, time, threading
from html import unescape

from datetime import datetime

import requests

CITY = "Mumbai"

WEBSITE_TIMEOUT_SECONDS = 15

ONLY_SAVE_PROBLEMS = {"SOCIAL_MEDIA_AS_WEBSITE"}
# A business with no real website is only worth calling if it looks active, so it needs a few Google reviews.
MIN_RATINGS_NO_SITE = 5

SHEET_HEADERS = [
    "Timestamp", "City", "Area", "Profession", "Business Name",
    "Owner Name", "Phone Number", "Email", "WhatsApp", "Instagram Handle",
    "Social Media Link", "Website URL", "Website Problem", "Google Maps URL", "Address", "Google Place ID"
]

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9"
}

PARKED_KEYWORDS = [
    "this domain is for sale", "buy this domain", "domain is parked",
    "parked domain", "parkingcrew", "hugedomains", "afternic",
    "sedo", "bodis", "godaddy auctions", "related searches"
]

HOSTING_EXPIRED_KEYWORDS = [
    "account suspended", "this account has been suspended",
    "hosting expired", "web hosting expired", "hosting account expired",
    "domain suspended", "website suspended", "site suspended",
    "this site has been suspended", "default web site page",
    "apache2 ubuntu default page", "plesk default page",
    "cgi-sys/suspendedpage.cgi", "bandwidth limit exceeded"
]

SOCIAL_MEDIA_DOMAINS = (
    "facebook.com", "fb.com", "instagram.com", "linktr.ee", "wa.me",
    "api.whatsapp.com", "whatsapp.com"
)

SOCIAL_LINK_RE = re.compile(
    r"https?://(?:www\.)?(?:facebook\.com|fb\.com|instagram\.com)/[^\s\"'<>]+",
    re.IGNORECASE
)

BUSINESS_SIGNALS = [
    "contact", "about us", "services", "booking", "appointment",
    "call us", "address", "whatsapp", "menu", "clinic", "hospital",
    "restaurant", "law firm", "real estate", "builder", "gym", "salon"
]

def clean(x):
    return re.sub(r"\s+", " ", str(x or "")).strip()

def normalize_url(url):
    url = clean(url)

    if not url:
        return ""

    return url if url.startswith("http") else f"https://{url}"

_REQUEST_STYLE = threading.local()
MOBILE_HEADERS = {
    "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9"
}

def fetch_website(url):
    start = time.time()

    try:
        res = requests.get(
            normalize_url(url),
            headers=getattr(_REQUEST_STYLE, "headers", HEADERS),
            timeout=WEBSITE_TIMEOUT_SECONDS,
            allow_redirects=True
        )

        return res, round(time.time() - start, 2), ""

    except requests.exceptions.SSLError as e:
        return None, "", f"SSL error: {e}"

    except Exception as e:
        return None, "", str(e)

def fetch_contact_page(url):
    """Fetch a page to read public contact details. Sites with a broken certificate are retried
    without verification, because those are exactly the leads whose email we still want."""
    try:
        return requests.get(url, headers=HEADERS, timeout=10, allow_redirects=True)
    except requests.exceptions.SSLError:
        try:
            import urllib3
            urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
            return requests.get(url, headers=HEADERS, timeout=10, allow_redirects=True, verify=False)
        except Exception:
            return None
    except Exception:
        return None

def is_social_media_url(url):
    url = normalize_url(url).lower()
    return any(domain in url for domain in SOCIAL_MEDIA_DOMAINS)

def first_social_link(html):
    match = SOCIAL_LINK_RE.search(html or "")
    return clean(match.group(0)) if match else ""

def is_parked_domain(html):
    html = re.sub(r'<(script|style)\b[^>]*>.*?</\1\s*>', ' ', html.lower(), flags=re.S)
    visible = ' '.join(unescape(re.sub(r'<[^>]*>', ' ', html)).split())
    if sum(signal in visible for signal in BUSINESS_SIGNALS) >= 2:
        return False
    explicit = ('this domain is for sale', 'this domain may be for sale',
                'this domain is parked', 'this domain name is for sale',
                'this domain is registered and parked')
    return any(phrase in visible for phrase in explicit)

def is_hosting_expired(html):
    html = re.sub(r'<(script|style)\b[^>]*>.*?</\1\s*>', ' ', html.lower(), flags=re.S)
    visible = ' '.join(unescape(re.sub(r'<[^>]*>', ' ', html)).split())
    if sum(signal in visible for signal in BUSINESS_SIGNALS) >= 2:
        return False
    return any(x in visible or x in html for x in HOSTING_EXPIRED_KEYWORDS)

VIEWPORT_RE = re.compile(r"<meta[^>]+name\s*=\s*[\"']?viewport", re.IGNORECASE)
CHALLENGE_MARKS = ("just a moment", "cf-browser-verification", "attention required", "access denied",
                   "enable javascript", "captcha", "checking your browser", "http-equiv=\"refresh\"")

def is_not_mobile_friendly(page):
    """True only for a real, loaded page with no viewport tag. Bot-check pages and thin shells are ignored."""
    low = page.lower()
    if "<body" not in low or any(mark in low for mark in CHALLENGE_MARKS):
        return False
    text = re.sub(r"<(script|style)\b[^>]*>.*?</\1\s*>", " ", low, flags=re.S)
    text = " ".join(unescape(re.sub(r"<[^>]*>", " ", text)).split())
    if len(text) < 200:
        return False
    return not VIEWPORT_RE.search(page)

CONFIRM_PROBLEMS = {"BAD_SSL", "WEBSITE_DOWN", "HOSTING_EXPIRED", "DOMAIN_PARKED", "NO_HTTPS", "NOT_MOBILE_FRIENDLY"}

def check_website(url):
    """A problem is only reported if it shows up again on a second look a few seconds later, made like a phone
    browser. That drops one-off glitches and pages that only block our first request."""
    first = _check_website_once(url)
    if first[0] not in CONFIRM_PROBLEMS:
        return first
    time.sleep(3)
    _REQUEST_STYLE.headers = MOBILE_HEADERS
    try:
        second = _check_website_once(url)
    finally:
        _REQUEST_STYLE.headers = HEADERS
    if second[0] == first[0]:
        return first
    return "UNVERIFIED", first[1], "", "Problem did not repeat on a second check (" + second[0] + ")"

def _check_website_once(url):
    if not url:
        return "NO_WEBSITE", "", "", "Google Places did not return a website"

    if is_social_media_url(url):
        return "SOCIAL_MEDIA_AS_WEBSITE", "", normalize_url(url), "Google website field points to social media"

    res, load_time, err = fetch_website(url)

    if res is None:
        verify = ('certificate_verify_failed', 'certificate verify failed')
        if err.startswith('SSL error:') and any(mark in err.lower() for mark in verify):
            retry, _, retry_error = fetch_website(url)
            if retry is None and retry_error.startswith('SSL error:') and any(mark in retry_error.lower() for mark in verify):
                return "BAD_SSL", load_time, "", "Certificate verification failed twice"
            if retry is not None:
                res = retry
        if res is None:
            return "UNVERIFIED", load_time, "", "Could not reliably verify the website"

    final_url = clean(getattr(res, "url", ""))
    if is_social_media_url(final_url):
        return "SOCIAL_MEDIA_AS_WEBSITE", load_time, final_url, "Website redirects to social media"
    if res.status_code >= 500:
        retry, _, _ = fetch_website(url)
        if retry is not None and retry.status_code >= 500:
            return "WEBSITE_DOWN", load_time, "", "Server returned an error twice"
        return "UNVERIFIED", load_time, "", "Server error could not be reproduced"
    if not res.ok:
        return "UNVERIFIED", load_time, "", "Website denied or did not serve the requested page"

    html = res.text.lower()
    social_link = first_social_link(res.text)

    if is_hosting_expired(html):
        return "HOSTING_EXPIRED", load_time, social_link, "Expired/suspended hosting detected"

    if is_parked_domain(html):
        retry, _, _ = fetch_website(url)
        if retry is not None and retry.ok and is_parked_domain(retry.text):
            return "DOMAIN_PARKED", load_time, social_link, "Explicit parking page found twice"
        return "UNVERIFIED", load_time, social_link, "Parking page could not be reproduced"

    if final_url.lower().startswith("http://"):
        # Google often lists the http:// address of a site that also works on https:// (browsers go straight to
        # https). Only flag the site when its https version genuinely does not work.
        secure, _, secure_error = fetch_website("https://" + final_url[len("http://"):])
        if secure is not None:
            if clean(getattr(secure, "url", "")).lower().startswith("http://"):
                return "NO_HTTPS", load_time, social_link, "https address redirects back to plain http"
        else:
            lowered = secure_error.lower()
            if secure_error.startswith("SSL error:") or "refused" in lowered or "connection reset" in lowered:
                return "NO_HTTPS", load_time, social_link, "Site has no working https (plain http only)"
            return "UNVERIFIED", load_time, social_link, "Could not confirm whether https works"

    if is_not_mobile_friendly(res.text):
        return "NOT_MOBILE_FRIENDLY", load_time, social_link, "Page has no mobile viewport tag"

    return "WEBSITE_WORKING", load_time, social_link, "Website is working, skipped"

WHATSAPP_RE = re.compile(
    r"(?:wa\.me|api\.whatsapp\.com/send\?phone=|whatsapp://send\?phone=)[/=]?(\d{7,15})",
    re.IGNORECASE
)

INSTAGRAM_RE = re.compile(
    r"(?:https?://)?(?:www\.)?instagram\.com/([A-Za-z0-9_.]+)/?",
    re.IGNORECASE
)

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")

BAD_EMAIL_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif")

BAD_EMAIL_DOMAINS = ("example.com", "sentry.io", "wixpress.com", "domain.com")

# Website templates often ship with sample addresses such as your@email.com; they are never real contacts.
PLACEHOLDER_LOCALS = {"your", "you", "youremail", "your-email", "your.email", "yourname", "your.name", "name", "fullname",
                      "username", "user", "email", "mail", "test", "sample", "demo", "someone", "johndoe", "john.doe",
                      "firstname", "lastname", "first.last", "xxx", "abc", "admin@admin"}
PLACEHOLDER_DOMAINS = ("email.com", "yourdomain.", "yoursite.", "yourwebsite.", "yourcompany.", "mydomain.", "mysite.",
                       "domain.", "website.com", "company.com", "test.com", "sample.", "example.", "site.com",
                       "address.com", "yourbusiness.", "emailaddress.")

def is_placeholder_email(email):
    local, _, domain = email.lower().partition("@")
    return local in PLACEHOLDER_LOCALS or any(domain.startswith(d) or domain == d.rstrip(".") for d in PLACEHOLDER_DOMAINS)

def _parse_emails(text):
    found = EMAIL_RE.findall(text)
    return [
        e for e in found
        if not any(e.lower().endswith(s) for s in BAD_EMAIL_SUFFIXES)
        and not any(d in e.lower() for d in BAD_EMAIL_DOMAINS)
        and not is_placeholder_email(e)
    ]

# ---- Email quality: only keep addresses that are likely to be read and able to receive mail ----
FREE_MAIL = {"gmail.com", "googlemail.com", "yahoo.com", "yahoo.in", "yahoo.co.in", "ymail.com", "outlook.com", "hotmail.com",
             "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "rediffmail.com", "zoho.com"}
UNMONITORED_LOCALS = {"webmaster", "postmaster", "hostmaster", "abuse", "root", "noreply", "no-reply", "donotreply", "do-not-reply",
                      "mailer-daemon", "bounce", "bounces", "privacy", "dmarc", "spam", "security", "domains", "whois"}
LOW_VALUE_LOCALS = {"admin", "administrator", "support", "helpdesk", "sales", "marketing", "hr", "careers", "jobs", "billing", "accounts"}
GOOD_LOCALS = {"info", "contact", "hello", "hi", "enquiry", "enquiries", "inquiry", "reservations", "booking", "bookings", "reception", "office", "mail"}
SECOND_LEVEL = {"co", "com", "org", "net", "gov", "ac", "edu", "ltd", "plc", "nic", "res", "gen", "firm", "ind"}
_MAIL_DOMAIN_CACHE = {}

def registrable_domain(host):
    host = re.sub(r"^https?://", "", (host or "").lower()).split("/")[0].split(":")[0].strip(".")
    parts = host.split(".")
    if len(parts) >= 3 and len(parts[-1]) == 2 and parts[-2] in SECOND_LEVEL:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:]) if len(parts) >= 2 else host

def domain_accepts_mail(domain):
    """False only when the domain clearly cannot receive email. Unclear results (timeouts) keep the address."""
    domain = domain.lower().strip(".")
    if domain in _MAIL_DOMAIN_CACHE:
        return _MAIL_DOMAIN_CACHE[domain]
    ok = True
    try:
        import dns.resolver, dns.exception
        try:
            answers = dns.resolver.resolve(domain, "MX", lifetime=6)
            ok = not all(str(r.exchange).strip(".") == "" for r in answers)   # "null MX" means no mail accepted
        except dns.resolver.NoAnswer:
            try:
                dns.resolver.resolve(domain, "A", lifetime=6)
            except dns.resolver.NoAnswer:
                ok = False
        except (dns.resolver.NXDOMAIN, dns.resolver.NoNameservers):
            ok = False
        except dns.exception.DNSException:
            ok = True
    except ImportError:
        import socket
        try:
            socket.getaddrinfo(domain, 25)
        except socket.gaierror:
            ok = False
        except Exception:
            ok = True
    _MAIL_DOMAIN_CACHE[domain] = ok
    return ok

def email_score(email, site_domain):
    local, _, domain = email.lower().partition("@")
    base = local.split("+")[0]
    score = 0
    if site_domain and registrable_domain(domain) == site_domain:
        score += 5
    if base in GOOD_LOCALS:
        score += 3
    elif base in LOW_VALUE_LOCALS:
        score -= 1
    elif re.fullmatch(r"[a-z]{2,}([._-][a-z]{2,})?", base):
        score += 2     # looks like a person's name
    return score

def pick_email(candidates, site_url=""):
    """Best usable address from the candidates, or "" if none passes: not a placeholder or unmonitored role address,
    on the business's own domain (or a free mail provider), and on a domain that can receive mail."""
    site_domain = "" if (not site_url or is_social_media_url(site_url)) else registrable_domain(normalize_url(site_url))
    usable = []
    for email in dict.fromkeys(e.strip().lower() for e in candidates):
        local, _, domain = email.partition("@")
        if local.split("+")[0] in UNMONITORED_LOCALS:
            continue
        if site_domain and registrable_domain(domain) != site_domain and domain not in FREE_MAIL:
            continue
        usable.append(email)
    for email in sorted(usable, key=lambda e: -email_score(e, site_domain)):
        if domain_accepts_mail(email.partition("@")[2]):
            return email
    return ""

def extract_email(base_url):
    if not base_url:
        return ""
    base = normalize_url(base_url).rstrip("/")
    pages_to_try = [base, f"{base}/contact", f"{base}/contact-us", f"{base}/about"]
    seen = set()
    for url in pages_to_try:
        if url in seen:
            continue
        seen.add(url)
        res = fetch_contact_page(url)
        if res is not None:
            email = pick_email(_parse_emails(res.text), base)
            if email:
                return email
    return ""

def extract_whatsapp(html):
    if not html:
        return ""
    match = WHATSAPP_RE.search(html)
    if match:
        number = match.group(1).lstrip("0")
        return f"+{number}" if not number.startswith("+") else number
    return ""

def extract_instagram_handle(social_link):
    if not social_link:
        return ""
    match = INSTAGRAM_RE.search(social_link)
    if match:
        handle = match.group(1).strip("_.")
        skip = {"p", "reel", "stories", "explore", "tv", "accounts", "shoppingbag"}
        if handle.lower() not in skip:
            return f"@{handle}"
    return ""

def place_name(place):
    return clean(place.get("displayName", {}).get("text", ""))

def place_phone(place):
    return clean(
        place.get("nationalPhoneNumber")
        or place.get("internationalPhoneNumber")
    )

def make_row(place, area, profession):
    name = place_name(place)
    address = clean(place.get("formattedAddress"))
    maps_url = clean(place.get("googleMapsUri"))
    status = clean(place.get("businessStatus"))
    phone = place_phone(place)
    website = clean(place.get("websiteUri"))

    if status and status != "OPERATIONAL":
        return None

    problem, load_time, social_link, _ = check_website(website)

    if problem not in ONLY_SAVE_PROBLEMS:
        return None

    if problem in ("NO_WEBSITE", "SOCIAL_MEDIA_AS_WEBSITE"):
        if int(place.get("userRatingCount") or 0) < MIN_RATINGS_NO_SITE:
            return None
        if problem == "NO_WEBSITE" and not phone:
            return None

    # Fetch page once and reuse HTML for all contact extractions
    page_html = ""
    if website and not is_social_media_url(website):
        try:
            r, _, _ = fetch_website(website)
            if r is None:
                r = fetch_contact_page(normalize_url(website))
            if r:
                page_html = r.text
        except Exception:
            pass

    emails = _parse_emails(page_html)
    email = pick_email(emails, website) or extract_email(website)
    whatsapp = extract_whatsapp(page_html)
    instagram_handle = extract_instagram_handle(social_link)

    if not any((phone, email, whatsapp, instagram_handle, social_link)):
        return None

    return [
        datetime.now().strftime("%Y-%m-%d"),
        CITY,
        area,
        profession,
        name,
        "",
        phone,
        email,
        whatsapp,
        instagram_handle,
        social_link,
        website,
        problem,
        maps_url,
        address,
        clean(place.get("id"))
    ]
