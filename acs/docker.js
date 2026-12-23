import express from 'express';
import axios from 'axios';

const router = express.Router();

// Helper: extract first numeric version string from tag name
function extractVersion(tag) {
  if (!tag) return null;
  const m = tag.match(/(\d+(?:\.\d+){0,2})/);
  return m ? m[1] : null;
}

function compareVersion(a, b) {
  if (!a || !b) return 0;
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

// GET /api/docker/latest
router.get('/latest', async (req, res) => {
  try {
    const repo = 'solusidigitalnet/genieacspanelapi';
    const url = `https://hub.docker.com/v2/repositories/${repo}/tags?page_size=100`;
    const resp = await axios.get(url, { timeout: 10000 });
    const results = resp.data && resp.data.results ? resp.data.results : [];

    let best = null; // { tag, version }
    results.forEach(r => {
      const tag = r.name;
      const ver = extractVersion(tag);
      if (!ver) return;
      if (!best || compareVersion(ver, best.version) === 1) {
        best = { tag, version: ver };
      }
    });

    if (!best) {
      return res.json({ success: true, latest: null });
    }

    return res.json({ success: true, latest: best.tag, latestNormalized: best.version });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
