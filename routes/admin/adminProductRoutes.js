import express from "express"
import { 
    getProducts, 
    getAddProduct, 
    addProduct,
    getEditProduct,
    editProduct,
    deleteProduct,
    toggleProductStatus
} from "../../controllers/admin/adminProductController.js"
import { adminAuthMiddleware } from "../../middleware/adminAuthMiddleware.js"
import adminNoCache from "../../middleware/adminNoCache.js"
import upload from "../../middleware/uploadMiddleware.js"
import {
    addCategory
} from "../../controllers/admin/adminCategoryController.js";


const router = express.Router()

router.use(adminNoCache)

//Product Managenment page
router.get("/admin/products", adminAuthMiddleware, getProducts)


//Add Product Page
router.get("/admin/products/add", adminAuthMiddleware, getAddProduct)


//Add Product
router.post("/admin/products/add", adminAuthMiddleware, upload.array("images", 13), addProduct)

//Edit product page
router.get("/admin/products/edit/:id", adminAuthMiddleware, getEditProduct)


//Edit Product
router.post("/admin/products/edit/:id", adminAuthMiddleware, upload.array("images", 13), editProduct)

//Delete product
router.post("/admin/products/delete/:id", adminAuthMiddleware, deleteProduct)

//Soft delete
router.post("/admin/products/toggle-status/:id", adminAuthMiddleware, toggleProductStatus)

// Add Category
router.post(
    "/admin/categories/add",
    adminAuthMiddleware,
    addCategory
);


export default router