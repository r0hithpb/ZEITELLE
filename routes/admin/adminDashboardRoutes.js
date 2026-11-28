import express from "express"

import {
    getAdminDashboard,
    getDashboardChartData,
    getBestSellers
} from "../../controllers/admin/adminDashboardController.js"

import {
    getSalesReport,
    downloadSalesReportPdf,
    downloadSalesReportExcel
} from "../../controllers/admin/adminSalesReportController.js"

import {
    adminAuthMiddleware
} from "../../middleware/adminAuthMiddleware.js"

const router = express.Router()

router.get("/admin/dashboard", adminAuthMiddleware, getAdminDashboard)

// Dashboard sales chart data (JSON)
router.get("/admin/dashboard/chart", adminAuthMiddleware, getDashboardChartData)

// Best selling products / categories / brands (JSON)
router.get("/admin/dashboard/best-selling", adminAuthMiddleware, getBestSellers)

// Sales report (daily / weekly / yearly / custom)
router.get("/admin/sales-report", adminAuthMiddleware, getSalesReport)

// Sales report downloads
router.get("/admin/sales-report/download/pdf", adminAuthMiddleware, downloadSalesReportPdf)
router.get("/admin/sales-report/download/excel", adminAuthMiddleware, downloadSalesReportExcel)


export default router