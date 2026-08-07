# Security Policy

## Supported Versions

Security fixes are currently applied to the latest version on `main`.

## Reporting A Vulnerability

If you discover a security issue, please do not open a public GitHub issue with exploit details.

Instead:

- contact the maintainer privately first
- include a clear description of the issue
- include reproduction steps if possible
- include impact details, such as whether credentials, tokens, or workspace data could be exposed

If you are using this project internally, use your normal private security or engineering channel.

## Sensitive Data

The following should never be committed to the repository:

- real Linear OAuth `clientSecret` values
- real Linear personal API keys (`lin_api_…`)
- real local `config.json` files
- token files such as `tokens.json`
- `.env` files containing private values

Safe examples should use placeholders only.
