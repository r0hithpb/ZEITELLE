
import express from "express";

import {
    getWishlist,
    getWishlistIds,
    addToWishlist,
    removeFromWishlist
} from "../../controllers/user/wishlistController.js";

import { authMiddleware } from "../../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", authMiddleware, getWishlist);
router.get("/ids", authMiddleware, getWishlistIds);

router.post("/add/:productId", authMiddleware, addToWishlist);
router.post("/remove/:productId", authMiddleware, removeFromWishlist);

export default router;
