import { Router, RequestHandler } from 'express';
import {
  listCategories,
  listMobileCategories,
  getMobileSubcategories,
  getCategoryById,
  getCategoryBusinessCards,
  getCategoryTree,
  createCategoryNode,
  updateCategoryNode,
  deleteCategoryNode,
} from '../controllers/categoryController';
import {
  getCategoryTreeAdminCompat,
  listRootCategoriesCompat,
  listCategoryChildrenCompat,
  checkCategoryDuplicateCompat,
  listCustomServicesCompat,
  approveCustomServiceCompat,
  rejectCustomServiceCompat,
  seedCategoriesCompat,
  uploadCategoryCsvCompat,
} from '../controllers/categoryAdminCompat';
import { requireAdminKey } from '../middleware/auth';

const router = Router();
const h = (fn: Function) => fn as RequestHandler;

router.get('/mobile', h(listMobileCategories));
router.get('/mobile/:categoryId/subcategories', h(getMobileSubcategories));
router.get('/tree', h(getCategoryTree));

// Admin routes: the Instantlly-admin portal authenticates with x-admin-key (an admin JWT is also accepted).
router.get('/tree/admin', requireAdminKey, h(getCategoryTreeAdminCompat));
router.get('/admin/all', requireAdminKey, h(listRootCategoriesCompat));
router.get('/admin/custom-services', requireAdminKey, h(listCustomServicesCompat));
router.post('/admin/check-duplicate', requireAdminKey, h(checkCategoryDuplicateCompat));
router.post('/admin/seed', requireAdminKey, h(seedCategoriesCompat));
router.put('/admin/approve-custom/:id', requireAdminKey, h(approveCustomServiceCompat));
router.put('/admin/reject-custom/:id', requireAdminKey, h(rejectCustomServiceCompat));
router.post('/admin/node/:id/upload-csv', requireAdminKey, h(uploadCategoryCsvCompat));
router.post('/admin/node', requireAdminKey, h(createCategoryNode));
router.put('/admin/node/:id', requireAdminKey, h(updateCategoryNode));
router.delete('/admin/node/:id', requireAdminKey, h(deleteCategoryNode));

router.get('/', h(listCategories));
router.get('/:id/children', requireAdminKey, h(listCategoryChildrenCompat));
router.get('/:id/cards', h(getCategoryBusinessCards));
router.get('/:id', h(getCategoryById));

export default router;
