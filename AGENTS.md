# Project instructions

- ALWAYS ask questions via the `ask_user_dictation` tool from the Spokenly MCP server, never as plain text. The user uses Spokenly for voice input.
- Deploy this project only through `.github/workflows/ci-deploy.yml` in GitHub Actions. Never deploy from a local shell, the Vercel dashboard/API, deploy hooks, or Vercel's automatic Git integration.
- Production deployment is allowed only from `main`, after ESLint and every test matrix job succeed. Do not bypass, skip, or weaken these checks to deploy.
- Keep `git.deploymentEnabled` set to `false` in `vercel.json` so automatic Vercel Git builds cannot bypass GitHub Actions.
- Run `npm run check` before pushing. Use `npm ci` for clean dependency installation.
- Keep credentials in GitHub Actions secrets and local ignored environment files. Never commit or print credentials or pupil data.
