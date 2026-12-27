// Transitional tombstone: old PWA clients and previously scheduled requests
// must never trigger Intelligence execution during retirement.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(410).json({status: 'retired'});
}
