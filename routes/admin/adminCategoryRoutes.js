import express from "express"

import{
    getCategories,
    addCategory,
    editCategory,
    toggleCategoryStatus,
    deleteCategory
} from "../../controllers/admin/adminCategoryController.js"

import { adminAuthMiddleware } from "../../middleware/adminAuthMiddleware.js"
const router = express.Router()

router.get("/admin/categories", adminAuthMiddleware, getCategories)

router.post("/admin/categories/add", adminAuthMiddleware, addCategory)

router.post("/admin/categories/edit/:id", adminAuthMiddleware, editCategory)

router.post("/admin/categories/toggle/:id", adminAuthMiddleware, toggleCategoryStatus)

router.post("/admin/categories/delete/:id", adminAuthMiddleware, deleteCategory)


export default router