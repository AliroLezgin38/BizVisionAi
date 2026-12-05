// Single Vercel Function that serves the whole Express API.
//
// The catch-all filename keeps the original request path (`/api/v1/...`), so
// the Express routes need no rewriting. The function itself lives in
// `server/dist/serverless.js` (built from `server/src/serverless.ts`), which is
// why the frontend and the backend deploy together as one Vercel project.
import handler from "../server/dist/serverless.js";

// Express parses the body itself (JSON body and multipart uploads), so Vercel
// must leave the request stream untouched.
export const config = { api: { bodyParser: false } };

export default handler;
