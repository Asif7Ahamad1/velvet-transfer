# Search discoverability
The public website remains Velvet Transfer, at https://velvet-transfer.hosted-api.workers.dev/.
The home page includes a descriptive title, search description, canonical address, Open Graph tags and a short JavaScript-disabled description. The sitemap lists only that homepage. API JSON responses have noindex, nofollow and no-store headers; robots.txt asks compliant crawlers not to visit API endpoints. Robots directives are not access control: existing pairing authentication, verification, CAPTCHA, rate limits, encryption and quotas remain unchanged. QR invitations keep their pairing data in a URL fragment, not in the sitemap. Do not publish active pairing links anywhere.
## Search Console
1. Sign in at https://search.google.com/search-console/ as the site owner.
2. Add a URL-prefix property for the exact HTTPS homepage origin.
3. Verify ownership using Google's official HTML tag or file method. Do not share your Google password or use someone else's verification token.
4. Submit sitemap.xml and request indexing of the homepage via URL Inspection.
5. Monitor indexing and brand-name searches. No search position or indexing date is guaranteed. This uses the free Search Console service, not paid advertising.
Reference: https://developers.google.com/search/docs/crawling-indexing/ask-google-to-recrawl
