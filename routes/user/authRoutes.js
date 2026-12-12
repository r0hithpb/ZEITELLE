import express from "express";
import passport from "passport";
import { guestMiddleware } from "../../middleware/guestMiddleware.js";
import { signupValidator, handleSignupValidation } from "../../validators/authValidator.js";

import {
    getSignupPage,
    getLoginPage,
    sendOtp,
    getVerifyOtpPage,
    verifySignupOtp,
    resendOtp,
    resendForgotPasswordOtp,
    postLogin,
    logout,
    getForgotPasswordPage,
    postForgotPassword,
    getForgotOtpPage,
    verifyForgotOtp,
    getResetPasswordPage,
    resetPassword
} from "../../controllers/user/authController.js";

import { generateToken } from "../../utils/jwt.js";

const router = express.Router();


// Signup Page
router.get("/signup", guestMiddleware, getSignupPage);


// Send Signup OTP
router.post("/send-otp", guestMiddleware, signupValidator, handleSignupValidation, sendOtp);


// Signup OTP Verification
router.get("/verify-otp", guestMiddleware, getVerifyOtpPage);

router.post("/verify-otp", guestMiddleware, verifySignupOtp);


// Resend Signup OTP
router.post("/resend-otp", guestMiddleware, resendOtp);


// Resend Forgot Password OTP
router.post("/resend-forgot-password-otp", resendForgotPasswordOtp);


// Login Page
router.get("/login", guestMiddleware, getLoginPage);


// Logout
router.get("/logout", logout);


// Normal Login
router.post("/login", postLogin);


// Forgot Password Page
router.get("/forgot-password", getForgotPasswordPage);


// Send Forgot Password OTP
router.post("/forgot-password", postForgotPassword);


// Forgot Password OTP Page
router.get("/forgot-otp", getForgotOtpPage);


// Verify Forgot Password OTP
router.post("/verify-forgot-otp", verifyForgotOtp);


// Reset Password Page
router.get("/reset-password", getResetPasswordPage);

// Reset Password
router.post("/reset-password", resetPassword);


// Google Authentication
router.get(
    "/auth/google",
    passport.authenticate("google", {
        scope: ["profile", "email"],
        session: false
    })
);


// Google Callback
router.get(
    "/auth/google/callback",

    passport.authenticate("google", {
        failureRedirect: "/login",
        session: false
    }),

    (req, res) => {

        console.log("Google login successful");

        const token = generateToken(req.user._id);

        // Set JWT cookie
        res.cookie("token", token, {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            maxAge: 24 * 60 * 60 * 1000,
            path: "/"
        });

        // Clear temporary referral cookie
        res.clearCookie("referralToken", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/"
        });

        return res.redirect("/");
    }
);


export default router;