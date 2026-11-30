import { Router, RequestHandler } from 'express';
import multer from 'multer';
import { authenticate, requireAdminKey } from '../middleware/auth';
import { requireFeature } from '../middleware/requireFeature';
import { body } from 'express-validator';
import {
  createPortalAd,
  updatePortalAd,
  deletePortalAd,
  getPortalAd,
  portalAdAnalytics,
  portalAdImage,
} from '../controllers/adsPortalCompat';
import {
  listAds,
  getMyCampaigns,
  getCampaign,
  createCampaign,
  updateCampaign,
  deleteCampaign,
  trackImpression,
  trackClick,
  getCampaignAnalytics,
  getCampaignVariants,
  listLegacyAds,
  getMyAds,
} from '../controllers/adController';

const router = Router();
const h = (fn: Function) => fn as RequestHandler;

router.get('/campaigns', h(listAds));
router.get('/campaigns/my', authenticate, requireFeature('basic_ads'), h(getMyCampaigns));
router.get('/campaigns/:id', authenticate, h(getCampaign));
router.post(
  '/campaigns',
  authenticate,
  requireFeature('ads', {
    requirePromotionId: true,
    promotionIdSource: 'body',
    promotionIdField: 'promotion_id',
  }),
  [
    body('title').isString().notEmpty().withMessage('title is required'),
    body('ad_type').isString().notEmpty().withMessage('ad_type is required'),
    body('promotion_id').isInt({ min: 1 }).withMessage('promotion_id is required'),
    body('daily_budget').optional().isFloat({ min: 100 }),
    body('duration_days').optional().isInt({ min: 1, max: 365 }),
  ],
  h(createCampaign)
);
router.put('/campaigns/:id', authenticate, h(updateCampaign));
router.delete('/campaigns/:id', authenticate, h(deleteCampaign));
router.post('/campaigns/:id/impression', h(trackImpression));
router.post('/campaigns/:id/click', h(trackClick));
router.get('/campaigns/:id/analytics', authenticate, requireFeature('analytics'), h(getCampaignAnalytics));
router.get('/campaigns/:id/variants', authenticate, h(getCampaignVariants));
router.get('/', h(listLegacyAds));
router.get('/my', authenticate, h(getMyAds));

// InstantllyAds portal (admin-only, except the image redirect which <img> tags need to call anonymously)
const portalUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith('image/')),
}).fields([
  { name: 'bottomImage', maxCount: 1 },
  { name: 'fullscreenImage', maxCount: 1 },
  { name: 'bottomVideo', maxCount: 1 },
  { name: 'fullscreenVideo', maxCount: 1 },
]);
router.get('/image/:id/:type', h(portalAdImage));
router.get('/analytics/summary', requireAdminKey, h(portalAdAnalytics));
router.post('/', requireAdminKey, portalUpload, h(createPortalAd));
router.get('/:id', requireAdminKey, h(getPortalAd));
router.put('/:id', requireAdminKey, portalUpload, h(updatePortalAd));
router.delete('/:id', requireAdminKey, h(deletePortalAd));

export default router;
