# Contributing

Thanks for your interest in improving `cxl-multilinear`.

## Development Setup

1. Install dependencies:

```bash
npm install
```

2. Build the project:

```bash
npm run build
```

3. Run tests:

```bash
npm run test
```

## Contribution Guidelines

- Keep changes focused and easy to review.
- Follow the existing TypeScript and CLI patterns already used in `src/`.
- Update `README.md` or examples when behavior or setup changes.
- Do not commit real OAuth credentials, local config, or token files.

## Pull Requests

Before opening a pull request:

- run `npm run build`
- run `npm run test`
- confirm no secrets or machine-specific paths were added to tracked files
- include a short explanation of why the change is needed

## Security

If your change touches authentication, token storage, or local config handling, review `SECURITY.md` before submitting.
