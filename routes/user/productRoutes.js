import express from "express";

import {
    getProducts,
    getProductDetails
} from "../../controllers/user/productController.js";

const router = express.Router();

// Product listing
router.get("/products", getProducts);

router.get("/products/:id", getProductDetails)

export default router;