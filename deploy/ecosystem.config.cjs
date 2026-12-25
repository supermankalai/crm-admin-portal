/**
 * PM2 processes on the server (docs/DEPLOYMENT.md):
 *   fitcrm-web   the web portal and mobile API (Next.js), on 127.0.0.1:3000 behind nginx
 *   fitcrm-jobs  alerts, reminders, push, subscription expiry, live-room cleanup (every minute)
 *
 * The web app is built into one of two folders (.next-a / .next-b) and deploy.sh switches between
 * them, so a build never touches the folder the running app is serving from.
 */
// The repository root (this file lives in deploy/).
const root = `${__dirname}/..`;
const distDir = process.env.NEXT_DIST_DIR || ".next-a";

module.exports = {
  apps: [
    {
      name: "fitcrm-web",
      cwd: root,
      script: "node_modules/next/dist/bin/next",
      args: "start --hostname 127.0.0.1 --port 3000",
      env: { NODE_ENV: "production", NEXT_DIST_DIR: distDir },
      // The server has 2 GB. Cap the JavaScript heap (it sits around 275 MB) so Node cleans up
      // before growing, and restart well before the box runs short.
      node_args: "--max-old-space-size=512",
      // One process: the app keeps no state in memory that needs sharing, but one is plenty to start.
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "768M",
      kill_timeout: 10000,
      time: true,
    },
    {
      name: "fitcrm-jobs",
      cwd: root,
      // Node itself runs the worker, with tsx loaded in the same process. (Through the tsx CLI the
      // worker was a child process: PM2 saw only the small wrapper, so max_memory_restart never
      // applied to the worker, and the wrapper cost another ~64 MB.)
      script: "scripts/jobs-run.ts",
      interpreter: "node",
      node_args: "--conditions=react-server --import tsx",
      args: "--watch",
      env: { NODE_ENV: "production" },
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "512M",
      time: true,
    },
  ],
};
