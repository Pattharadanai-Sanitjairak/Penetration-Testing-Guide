/*
 * Seeds data/library.json with sample reference content (no customer data).
 * Usage: npm run seed   (overwrites data/library.json)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ref = (title, url, author, date) => ({ title, url, author, date });

const library = {
  meta: {
    title: 'Pentest Test Case Library',
    author: 'Pattharadanai Sanitjairak'
  },
  engagements: [
    {
      id: 'eng-web',
      code: 'WEBP',
      name: 'Web Application Penetration Testing',
      about: `## Purpose

Use this engagement type when scoping or executing a **web application penetration test** — a black-box or grey-box assessment of a browser-reachable application and its APIs.

## What belongs here

- Authentication, session and access-control weaknesses
- Input-handling flaws (injection, XSS, SSRF, file inclusion)
- Business-logic abuse and workflow bypasses
- Configuration and transport-security issues

## Scope notes

- Test cases describe **how to verify** a weakness in a controlled, authorized manner.
- Every case assumes a signed scope and rules of engagement exist before testing starts.
- Never run destructive payloads (deletes, mass updates, denial of service) without written approval.`,
      categories: [
        {
          id: 'cat-web-auth',
          code: 'AUTH',
          name: 'Authentication Testing',
          description: 'Test cases covering credential handling, login flows, account lockout, and session establishment.',
          cases: [
            {
              id: 'tc-web-auth-1',
              number: 1,
              title: 'Testing for Default Credentials',
              testObjectives: `- Determine whether the application ships with or accepts **default, well-known, or blank credentials** for any account.
- Identify accounts that use predictable usernames (for example \`admin\`, \`administrator\`, \`root\`, \`test\`).
- Confirm whether the credentials grant access to privileged functionality.`,
              howToTest: `1. Fingerprint the technology stack (response headers, error pages, framework fingerprints) and note the product name and version.
2. Identify the login surface: main login form, admin panels, API endpoints, vendor consoles, and management interfaces.
3. Try a short list of product-specific defaults — **at most 10 attempts per service** to stay below lockout thresholds. For example:

   | Product | Username | Password |
   |---|---|---|
   | Apache Tomcat Manager | \`tomcat\` | \`tomcat\` |
   | Jenkins | \`admin\` | \`admin\` |
   | Edge router / appliance | \`admin\` | \`admin\` |

4. Confirm any hit by logging in and locating a privileged function (admin page, user management, configuration).
5. Record the account, the exact request/response, and the privilege level obtained.

> **Rules of engagement:** stop at the first confirmed hit, do not change the password, and never use the account to enumerate other systems.`,
              references: [
                ref(
                  'WSTG-ATHN-02: Testing for Default Credentials',
                  'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/04-Authentication_Testing/02-Testing_for_Default_Credentials',
                  'OWASP',
                  '2024-02'
                ),
                ref(
                  'Password-based authentication',
                  'https://portswigger.net/web-security/authentication/password-based',
                  'PortSwigger',
                  '2024'
                )
              ]
            },
            {
              id: 'tc-web-auth-2',
              number: 2,
              title: 'Testing for Weak Account Lockout',
              testObjectives: `- Determine whether repeated failed logins trigger a lockout, throttle, or CAPTCHA.
- Identify whether the lockout applies per account, per IP address, or per session.
- Check whether the lockout can be bypassed or whether it enables a denial-of-service against valid users.`,
              howToTest: `1. Establish a baseline: make one failed login and record the response and status code.
2. Send a **bounded** series of failed attempts against a single test account — 8 attempts is usually enough to observe the policy without locking a real user out:

   \`\`\`bash
   for i in $(seq 1 8); do
     curl -s -o /dev/null -w "%{http_code}\\n" -X POST "$TARGET/login" \\
       -d "username=lockout-test@example.com&password=wrong$i"
   done
   \`\`\`

3. Observe whether responses change (status code, message, delay, CAPTCHA, lockout notice).
4. Verify whether a **valid** password for the test account is now rejected, and whether the lockout expires.
5. Check for bypasses: a different \`X-Forwarded-For\` header, a new session cookie, case changes in the username, or the mobile API endpoint.
6. Record the number of attempts to lockout, scope, expiry, and any bypass tested.`,
              references: [
                ref(
                  'WSTG-ATHN-03: Testing for Weak Lock Out Mechanism',
                  'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/04-Authentication_Testing/03-Testing_for_Weak_Lock_Out_Mechanism',
                  'OWASP',
                  '2024-02'
                )
              ]
            }
          ]
        },
        {
          id: 'cat-web-accs',
          code: 'ACCS',
          name: 'Access Control Testing',
          description: 'Test cases for authorization boundaries: object-level, function-level, and horizontal/vertical privilege checks.',
          cases: [
            {
              id: 'tc-web-accs-1',
              number: 1,
              title: 'Testing for Insecure Direct Object References (IDOR)',
              testObjectives: `- Determine whether the application authorizes access to objects based on a user-supplied identifier alone.
- Identify endpoints where changing an identifier exposes another user's or tenant's data.
- Distinguish a true IDOR from intentionally public identifiers.`,
              howToTest: `1. Create two test accounts in the same tenant (user A and user B), and a second-tenant account if available.
2. Capture authenticated requests as user A that reference an object by identifier, for example \`GET /api/invoices/1042\`, \`GET /users/57/profile\`, or \`GET /files?id=9f2c…\`.
3. Replay each request as user B with the same identifier and note the status code and response body.
4. Also test common identifier variations:
   - numeric neighbours (\`1041\`, \`1043\`)
   - UUID case/version changes
   - alternative identifiers leaked in responses or error messages
5. Compare responses byte-for-byte where possible; a \`200 OK\` returning user B's record indicates broken object-level authorization.
6. Record the request pair (A vs B), the object owner, and the data exposed.

> Prefer read-only checks. Do not modify or delete another user's objects.`,
              references: [
                ref(
                  'WSTG-AUTHZ-04: Testing for Insecure Direct Object References',
                  'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/05-Authorization_Testing/04-Testing_for_Insecure_Direct_Object_References',
                  'OWASP',
                  '2024-02'
                ),
                ref(
                  'IDOR — Access control vulnerabilities',
                  'https://portswigger.net/web-security/access-control/idor',
                  'PortSwigger',
                  '2024'
                )
              ]
            }
          ]
        },
        {
          id: 'cat-web-inj',
          code: 'INJT',
          name: 'Injection Testing',
          description: 'Test cases for injection flaws, starting with SQL injection in authentication and lookup parameters.',
          cases: [
            {
              id: 'tc-web-inj-1',
              number: 1,
              title: 'Testing for SQL Injection in Login Forms',
              testObjectives: `- Determine whether login or lookup parameters are concatenated into SQL queries without parameterization.
- Identify error-based, boolean-based, and time-based behavior differences.
- Confirm exploitable injection **without** extracting real user data.`,
              howToTest: `1. Map the parameters that reach the database: login fields, search boxes, filter/sort parameters, and \`id\` values.
2. Send single-quote probes and compare responses:

   \`\`\`
   username=alice'          → 500 / SQL error?
   username=alice''         → normal 401?
   username=alice' -- -     → login bypass?
   \`\`\`

3. Confirm boolean-based behavior by comparing a true condition against a false one and looking for consistent differences in status, body length, or timing.
4. If no visible signal, use a bounded time-based check (for example \`AND SLEEP(2)\`) and confirm the delay repeats.
5. Stop when the injection is confirmed. Do not dump data, enumerate tables, or write files.

> Note the exact parameter, payload, and observed response for the report.`,
              references: [
                ref(
                  'WSTG-INPV-05: Testing for SQL Injection',
                  'https://owasp.org/www-project-web-security-testing-guide/latest/4-Web_Application_Security_Testing/07-Input_Validation_Testing/05-Testing_for_SQL_Injection',
                  'OWASP',
                  '2024-02'
                ),
                ref(
                  'SQL injection — Web Security Academy',
                  'https://portswigger.net/web-security/sql-injection',
                  'PortSwigger',
                  '2024'
                )
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'eng-moba',
      code: 'MOBA',
      name: 'Mobile Application Penetration Testing',
      about: `## Purpose

Use this engagement type for **Android and iOS application assessments** — white-box, grey-box, or black-box testing of the mobile client, its local storage, and its network communication.

## What belongs here

- Local data storage and keychain / keystore usage
- Network communication, TLS configuration, and certificate pinning
- Authentication, session, and platform-interaction issues
- Reverse-engineering and tamper-detection checks

## Scope notes

- Use a dedicated test device or emulator that you are permitted to modify.
- Prefer non-rooted instrumentation (for example a debuggable build) where possible; document when root/jailbreak is required.`,
      categories: [
        {
          id: 'cat-moba-stor',
          code: 'STOR',
          name: 'Data Storage Testing',
          description: 'Test cases for how the app stores data on the device: files, databases, preferences, and logs.',
          cases: [
            {
              id: 'tc-moba-stor-1',
              number: 1,
              title: 'Testing for Sensitive Data in Local Storage (Android)',
              testObjectives: `- Determine whether the app writes sensitive data (tokens, credentials, PII) to world-readable or unprotected local storage.
- Identify which storage locations contain sensitive values: shared preferences, SQLite databases, files, cache, and logs.
- Confirm whether data remains after logout or is excluded from backup.`,
              howToTest: `1. Install the app on a test device or emulator and drive it through login and the main flows.
2. Inspect the app's private data directory:

   \`\`\`bash
   adb shell run-as <package> ls -laR /data/data/<package>
   \`\`\`

3. Search for secrets in shared preferences, databases, and logs:

   \`\`\`bash
   adb shell run-as <package> grep -rEi "token|secret|password|api[_-]?key" /data/data/<package>
   adb logcat -d | grep -i <package>
   \`\`\`

4. Check \`android:allowBackup\` and \`android:debuggable\` in the manifest, and whether sensitive files are excluded from backup.
5. Verify the data is removed or invalidated on logout.
6. Record file paths, a redacted sample of the value, and the impact (for example: token usable after logout).`,
              references: [
                ref('OWASP Mobile Application Security Testing Guide (MASTG)', 'https://mas.owasp.org/MASTG/', 'OWASP', '2024'),
                ref('OWASP Mobile Top 10', 'https://owasp.org/www-project-mobile-top-10/', 'OWASP', '2024')
              ]
            }
          ]
        },
        {
          id: 'cat-moba-netw',
          code: 'NETW',
          name: 'Network Communication Testing',
          description: 'Test cases for transport security: TLS validation, certificate pinning, and cleartext traffic.',
          cases: [
            {
              id: 'tc-moba-netw-1',
              number: 1,
              title: 'Testing for Missing Certificate Pinning',
              testObjectives: `- Determine whether the app validates the server certificate chain against the system trust store only.
- Identify whether a user-installed proxy CA is trusted for API traffic.
- Confirm whether an attacker positioned on the network path can read or modify API traffic.`,
              howToTest: `1. Configure an interception proxy (Burp Suite or mitmproxy) and install its CA certificate as a **user** certificate on the test device.
2. Route app traffic through the proxy and exercise login and core API calls.
3. Observe whether HTTPS requests appear in the proxy history:
   - traffic visible → no pinning (or pinning not enforced on this path)
   - TLS handshake failures → pinning or certificate transparency enforcement is likely present
4. If pinning is suspected, test whether it applies to every endpoint and host (CDN, analytics, auth) rather than only the primary API.
5. Record the endpoints affected, the platform, and whether pinning was bypassed with a standard instrumentation framework.`,
              references: [
                ref('OWASP Mobile Application Security Testing Guide (MASTG)', 'https://mas.owasp.org/MASTG/', 'OWASP', '2024'),
                ref('Network security configuration', 'https://developer.android.com/privacy-and-security/security-config', 'Android Developers', '2024')
              ]
            }
          ]
        }
      ]
    }
  ]
};

mkdirSync(path.join(root, 'data'), { recursive: true });
const out = path.join(root, 'data', 'library.json');
writeFileSync(out, JSON.stringify(library, null, 2) + '\n', 'utf8');
console.log('Seeded', out);
