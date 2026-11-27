import express from "express";

import {
    getOrders,
    updateOrderStatus,
    getOrderDetails,
    updateEntireOrderReturn,
    updateOrderItemReturn
} from "../../controllers/admin/adminOrderController.js";

import { adminAuthMiddleware } from "../../middleware/adminAuthMiddleware.js";
import adminNoCache from "../../middleware/adminNoCache.js";

const router = express.Router();

router.use(adminNoCache);

router.get(
    "/admin/orders",
    adminAuthMiddleware,
    getOrders
);

router.get(
    "/admin/orders/:id",
    adminAuthMiddleware,
    getOrderDetails
);

router.post(
    "/admin/orders/:id/status",
    adminAuthMiddleware,
    updateOrderStatus
);

// Entire-order return decision
router.post(
    "/admin/orders/:id/return",
    adminAuthMiddleware,
    updateEntireOrderReturn
);

// Individual product return decision
router.post(
    "/admin/orders/:id/items/:itemIndex/return",
    adminAuthMiddleware,
    updateOrderItemReturn
);

export default router;