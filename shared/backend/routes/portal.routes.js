import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import accountManagementRoutes from '../../../departments/account-management/backend/routes.js';
import adminRoutes from '../../../departments/admin/backend/routes.js';
import managerRoutes from '../../../departments/manager/backend/routes.js';
import marketingRoutes from '../../../departments/marketing/backend/routes.js';
import studioRoutes from '../../../departments/studio/backend/routes.js';

const router = Router();

router.use(requireAuth);
router.use(studioRoutes);
router.use(managerRoutes);
router.use(marketingRoutes);
router.use(accountManagementRoutes);
router.use(adminRoutes);

export default router;
