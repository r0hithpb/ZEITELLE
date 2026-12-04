import express from "express"

import {
    getProfilePage,
    getEditProfilePage,
    updateProfile,
    getChangeEmailPage,
    changeEmail,
    getEmailChangeOtpPage,
    verifyEmailChangeOtp,
    resendEmailChangeOtp,
    getAddAddressPage,
    addAddress,
    getEditAddressPage,
    editAddress,
    deleteAddress,
    setDefaultAddress,
    getChangePasswordPage,
    changePassword,
    uploadProfileImage,
    checkPincode
} from "../../controllers/user/userController.js";


import{
    getProducts,
    getProductDetails
} from "../../controllers/user/productController.js"

import {
    getWalletPage,
    createWalletTopupOrder,
    verifyWalletTopupPayment
} from "../../controllers/user/walletController.js"

import { getReferralDashboard } from "../../controllers/user/referralController.js";


import {authMiddleware} from "../../middleware/authMiddleware.js"
import upload from "../../middleware/uploadMiddleware.js"
import { setMessage } from "../../utils/message.js"

const router = express.Router()


//Product routes
router.get("/products", getProducts)

//Product details page
router.get("/products/:id", getProductDetails)



//Display Profile
router.get("/profile",authMiddleware,getProfilePage)

// PIN code check (used by the address form)
router.get("/api/pincode/:pincode", authMiddleware, checkPincode)


//Wallet
router.get("/wallet", authMiddleware, getWalletPage)

// Add money to wallet (Razorpay)
router.post("/wallet/add-money/create-order", authMiddleware, createWalletTopupOrder)
router.post("/wallet/add-money/verify", authMiddleware, verifyWalletTopupPayment)

// Referral Dashboard
router.get("/referrals", authMiddleware, getReferralDashboard);



//Profile image
// router.post("/profile/image", authMiddleware, upload.single("profileImage"), uploadProfileImage)
router.post("/profile/image", 
    authMiddleware, (req,res,next)=>{
        upload.single("profileImage")(req,res,(error)=>{
            if(error){
                console.error("Profile image upload error:", error.message)

                setMessage(res,"error", error.message)
                return res.redirect("/profile")
            }
            next()
        })
    },
    uploadProfileImage
)



//Add address Page
router.get("/profile/addresses/add", authMiddleware, getAddAddressPage)


//add address
router.post("/profile/addresses/add", authMiddleware, addAddress)


//Edit Address page
router.get("/profile/addresses/edit/:id", authMiddleware, getEditAddressPage)


//Edit Adddress
router.post("/profile/addresses/edit/:id", authMiddleware, editAddress)


//Delete Address
router.post("/profile/addresses/delete/:id", authMiddleware, deleteAddress)


//Set Default Address
router.post("/profile/addresses/default/:id", authMiddleware, setDefaultAddress)


//Edit Profile Page
router.get("/profile/edit",authMiddleware,getEditProfilePage)


//Update Profile
router.post("/profile/edit",authMiddleware,updateProfile)


//Change email
router.get("/profile/change-email",authMiddleware,getChangeEmailPage)


//Send email chnage OTP
router.post("/profile/change-email",authMiddleware,changeEmail)


//Change Password Page
router.get("/profile/change-password", authMiddleware, getChangePasswordPage)


//Change Password
router.post("/profile/change-password", authMiddleware, changePassword)


//Email chnage OTP page
router.get("/email-change-otp",authMiddleware,getEmailChangeOtpPage)


//Verify Email chnage OTP
router.post("/email-change-otp",authMiddleware,verifyEmailChangeOtp)


// Resend Email Change OTP
router.post(
    "/resend-email-change-otp",
    authMiddleware,
    resendEmailChangeOtp
);

export default router