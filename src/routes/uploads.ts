import { Router, Request, Response } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth';
import { AuthRequest } from '../middleware/auth';
import { uploadToS3 } from '../utils/s3';
import { presignChatUpload, MAX_CHAT_FILE_BYTES } from '../utils/chatUpload';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
});

router.post(
  '/image',
  authenticate,
  upload.single('file'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file provided' });
        return;
      }
      const userId = (req as AuthRequest).user?.userId || (req as any).userId;
      const ext = req.file.originalname?.split('.').pop() || 'jpg';
      const key = `business-logos/${userId}/${Date.now()}.${ext}`;
      const url = await uploadToS3(req.file.buffer, key, req.file.mimetype);
      res.json({ url });
    } catch (err: any) {
      console.error('[Upload] S3 upload failed:', err.message);
      res.status(500).json({ error: 'Upload failed' });
    }
  }
);

router.post(
  '/ad-creative',
  authenticate,
  upload.single('file'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file provided' });
        return;
      }
      const userId = (req as AuthRequest).user!.userId;
      const ext = req.file.originalname?.split('.').pop() || 'jpg';
      const rand = Math.random().toString(36).slice(2, 8);
      const key = `ad-creatives/${userId}/${Date.now()}-${rand}.${ext}`;
      const url = await uploadToS3(req.file.buffer, key, req.file.mimetype);
      res.json({ url });
    } catch (err: any) {
      console.error('[Upload] Ad creative upload failed:', err.message);
      res.status(500).json({ error: 'Upload failed' });
    }
  }
);

router.post(
  '/chat-image',
  authenticate,
  upload.single('file'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file provided' });
        return;
      }
      const userId = (req as AuthRequest).user!.userId;
      const ext = req.file.originalname?.split('.').pop() || 'jpg';
      const key = `chat-images/${userId}/${Date.now()}.${ext}`;
      const url = await uploadToS3(req.file.buffer, key, req.file.mimetype);
      res.json({ url });
    } catch (err: any) {
      console.error('[Upload] Chat image upload failed:', err.message);
      res.status(500).json({ error: 'Upload failed' });
    }
  }
);

// Event media: company logo (single) or venue images (up to 5)
router.post(
  '/event-media',
  authenticate,
  upload.single('file'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file provided' });
        return;
      }
      const userId = (req as AuthRequest).user!.userId;
      const folder = (req.query.folder as string) === 'venue' ? 'event-venue' : 'event-logos';
      const ext = req.file.originalname?.split('.').pop() || 'jpg';
      const rand = Math.random().toString(36).slice(2, 10);
      const key = `${folder}/${userId}/${Date.now()}-${rand}.${ext}`;
      const url = await uploadToS3(req.file.buffer, key, req.file.mimetype);
      res.json({ url });
    } catch (err: any) {
      console.error('[Upload] Event media upload failed:', err.message);
      res.status(500).json({ error: 'Upload failed' });
    }
  }
);

// Chat files of any type: returns a direct-to-S3 upload link.
router.post('/chat-file', authenticate, async (req: Request, res: Response): Promise<void> => {
  const { name, contentType, size } = req.body || {};
  if (typeof name !== 'string' || !name || !Number.isInteger(size) || size <= 0) {
    res.status(400).json({ error: 'name and size are required' });
    return;
  }
  if (size > MAX_CHAT_FILE_BYTES) {
    res.status(413).json({ error: 'Files can be up to 100 MB' });
    return;
  }
  try {
    const userId = (req as AuthRequest).user!.userId;
    res.json(await presignChatUpload(userId, name, String(contentType || 'application/octet-stream'), size));
  } catch (err: any) {
    console.error('[Upload] Chat file link failed:', err.message);
    res.status(500).json({ error: 'Upload failed' });
  }
});

export default router;
