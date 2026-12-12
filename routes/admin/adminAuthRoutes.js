import express from "express"

import{
    getAdminLoginPage,
    postAdminLogin,
    adminLogout,
    getAdminForgotPasswordPage,
    sendAdminForgotPasswordOtp,
    getAdminForgotOtpPage,
    verifyAdminForgotOtp,
    getAdminResetPasswordPage,
    resetAdminPassword
} from "../../controllers/admin/adminAuthController.js"

const router = express.Router()


//Admin root: /admin -> dashboard (or login when there is no admin token)
router.get("/admin", (req, res) => {

    //Do not let the browser cache this redirect
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private")

    return res.redirect(
        req.cookies.adminToken ? "/admin/dashboard" : "/admin/login"
    )
})


//Admin Login page
router.get("/admin/login", getAdminLoginPage)

//Admin Login
router.post("/admin/login", postAdminLogin)


//Admin forgot pswd page
//shw forgot pswd page
router.get("/admin/forgot-password", getAdminForgotPasswordPage)


//Send OTP to admin email
router.post("/admin/forgot-password", sendAdminForgotPasswordOtp)


//Admin OTP verification
//Show OTP page
router.get("/admin/forgot-otp", getAdminForgotOtpPage)


//Verify OTP
router.post("/admin/forgot-otp", verifyAdminForgotOtp)


//Admin Reset pswd
//Show reset pswd page
router.get("/admin/reset-password", getAdminResetPasswordPage)


//Update admin pswd
router.post("/admin/reset-password", resetAdminPassword)




//Admin Logout
router.get("/admin/logout", adminLogout)

export default router