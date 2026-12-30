# Security and privacy answers for campuses (HECVAT preparation)

Drafted 29 December 2026 from the code. These are prepared answers, not the finished HECVAT. The official workbook comes from EDUCAUSE (version 4.1.6 was current when this was written): copy these into it. HECVAT 4 covers security, privacy, accessibility and AI.

"In code" means it was read in this repository. "Owner" means only the company can answer. Nothing here has been audited by an outsider.

## Company

| Question | Answer | Source |
|---|---|---|
| Legal name, address, contacts, years in business | To fill in | Owner |
| SOC 2, ISO 27001 or similar | None found | Owner to confirm |
| Penetration test by an outsider | None found | Owner to confirm |
| Cyber insurance | To fill in | Owner |
| Breaches in the last three years | To fill in | Owner |
| Written security, incident and continuity policies | None found in the repository | **Gap** |
| Staff background checks and training | To fill in | Owner |
| A public address for reporting security problems | None (`security.txt` is missing) | **Gap** |

## Hosting and data

| Question | Answer | Source |
|---|---|---|
| Where it runs | Google Cloud Run and Firebase, region us-west1. Media files may use other storage providers | In code. Owner to list every provider |
| Encryption in transit | HTTPS, with browsers told to insist on it for a year | In code |
| Encryption at rest | Google's standard encryption. Museion does not add its own layer | Provider default |
| Are customers kept apart | Yes, by checks in the server. All campuses share one database | In code |
| Can a browser read Museion records directly | No. No database rule opens them, so everything goes through the server's checks | In code |
| Backups and restore tests | Point-in-time recovery is set for two other databases. Not confirmed for the one Museion uses | **Confirm in Google Cloud** |
| Recovery time and recovery point targets | Not written down | **Gap** |

## Signing in and access

| Question | Answer | Source |
|---|---|---|
| Campus single sign-on (SAML or OIDC) | Built, not yet tried with a real campus. Needs Firebase Identity Platform turned on | In code |
| Two-step sign-in | None of our own. A campus that signs in through its own system uses its own | **Gap** |
| Roles | Project lead, team roles, and a research office that sees only what a lead shares | In code, tested |
| Proof that a campus is who it says | A DNS record on its own domain | In code, tested |
| Record of actions | Each project change joins a chain of fingerprints, with public timestamps about every hour | In code, tested |
| Do staff have access to customer data | Site administrators do | Owner to describe who, and how it is reviewed |

## Building it safely

| Question | Answer | Source |
|---|---|---|
| Code scanning | Weekly CodeQL, and secret scanning | In code |
| Checks of outside packages | Every day | In code |
| Limits on request rates | Yes, for every kind of request | In code |
| Content security policy | Watching only, not blocking yet | **Gap** |
| Monitoring | Automatic checks every 15 minutes. A person decides on fixes | In code, schedule not confirmed live |

## Privacy

| Question | Answer | Source |
|---|---|---|
| Who owns the data | The people and institutions who made it. See `CAMPUS_TERMS_DRAFT.md` | Draft terms |
| Is it sold or used for adverts | To confirm for the whole platform. Museion itself does not do it | Owner |
| What leaves Plajah for the public timestamp | Only a fingerprint. Never names, titles or readings | In code, tested |
| Taking data out | A whole project downloads as one file, checksums included. Each person can take their own credit record, even after leaving | In code, tested |
| Deleting an account | **Not met.** The page promises everything goes within 30 days. The button removes the login and connected social accounts. Nothing found in the code removes the rest | **Fix before any campus signs** |
| Student records under FERPA | Supported by the draft terms, which a lawyer must review | **Legal** |
| Health records under HIPAA | Not for Museion. Do not put patient data in a project | Decision |

## AI

| Question | Answer | Source |
|---|---|---|
| Does Museion need AI | No. Projects, records, the Integrity Desk, drawing readers and simulations run without it | In code |
| Where AI can be used | The Aria helper in the drawing and electronics rooms, and Muse on social posts (plain-language versions and questions), when a person asks | In code |
| Which AI companies, and do they train on what is sent | Muse uses Anthropic. The rest, and their terms, to fill in | Owner |
| Can a campus turn it off | Not yet as a campus setting | **Gap** |

## Do these first

1. Make account deletion do what the page says.
2. Confirm backups for the main database, and restore one to prove it.
3. Add two-step sign-in for administrators.
4. Write the incident plan and publish a contact for security reports.
5. List every company that handles data.
6. Get an outside penetration test.
