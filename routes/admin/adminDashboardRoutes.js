import express from "express"
import{
    getAdminDashboard
} from "../../controllers/admin/adminDashboardController.js"

import{
    adminAuthMiddleware
} from "../../middleware/adminAuthMiddleware.js"

const router = express.Router()

router.get("/admin/dashboard", adminAuthMiddleware, getAdminDashboard)


export default router