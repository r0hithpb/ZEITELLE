import Admin from "../../models/adminModel.js"
import bcrypt from "bcrypt"
import jwt from "jsonwebtoken"

import {
    generateAdminToken,
    generateAdminResetToken
} from "../../utils/jwt.js"

import { sendOtpEmail } from "../../services/emailService.js"
import { setMessage } from "../../utils/message.js"




//Admin login page
export const getAdminLoginPage = (req, res) => {

    //Prevent browser caching
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private")
    res.set("Pragma", "no-cache")
    res.set("Expires", "0")

    //Admin already has token
    const token = req.cookies.adminToken

    if (token) {
        return res.redirect("/admin/dashboard")
    }

    res.render("admin/login")
}


//Admin Login
export const postAdminLogin = async (req, res) => {

    try {

        const { email, password } = req.body

        console.log("Admin login email:", email)

        //check email & pswd
        if (!email || !password) {

            setMessage(res,"error","Email and password are required")

            return res.redirect("/admin/login")
        }


        //Find admin
        const admin = await Admin.findOne({
            email: email.trim().toLowerCase()
        })

        console.log("Admin found:", admin ? "Yes" : "No")


        //Admin not found
        if (!admin) {

            setMessage(res,"error","Invalid email or password")

            return res.redirect("/admin/login")
        }


        console.log("Password hash exists:", !!admin.password)


        //compare pswd
        const isPasswordMatch = await bcrypt.compare(password,admin.password)

        console.log("Password match:", isPasswordMatch)


        //Wrong pswd
        if (!isPasswordMatch) {

            setMessage(res,"error","Invalid email or password")

            return res.redirect("/admin/login")
        }


        //Generate admin JWT
        const token = generateAdminToken(admin._id)


        //Store token in cookie
        res.cookie("adminToken", token, {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            maxAge: 24 * 60 * 60 * 1000,
            path: "/"
        })


        console.log("Admin login successful")


        return res.redirect("/admin/dashboard")


    } catch (error) {

        console.error("Admin login error:", error)

        setMessage(
            res,
            "error",
            "Something went wrong. Please try again"
        )

        return res.redirect("/admin/login")
    }
}



//Admin forgot pswd page
export const getAdminForgotPasswordPage = (req, res) => {
    
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private")
    res.set("Pragma", "no-cache")
    res.set("Expires", "0")

    if(req.cookies.adminToken){
        return res.redirect("/admin/dashboard")
    }

    res.render("admin/forgotPassword")
}



//Admin forgot pswd page
export const sendAdminForgotPasswordOtp = async (req, res) => {

    try {

        const { email } = req.body


        //check email
        if (!email) {

            setMessage(res,"error","Please enter your email")

            return res.redirect("/admin/forgot-password")
        }


        //Find admin
        const admin = await Admin.findOne({
            email: email.trim().toLowerCase()
        })


        //Admin not found
        if (!admin) {

            setMessage(res,"error","No admin account found with this email")

            return res.redirect("/admin/forgot-password")
        }


        //generate OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString()


        // OTP expires in 1min
        const otpExpiresAt = new Date(Date.now() + 60 * 1000)


        //store OTP
        admin.otp = otp
        admin.otpExpiresAt = otpExpiresAt

        await admin.save()


        //send OTP
        await sendOtpEmail(admin.email, otp)


        return res.redirect(`/admin/forgot-otp?email=${encodeURIComponent(admin.email)}`)


    } catch (error) {

        console.error("Admin forgot password OTP error:",error)

        setMessage(res,"error","Unable to send OTP. Please try again")

        return res.redirect("/admin/forgot-password")
    }
}



//Admin forgot OTP page
// Admin forgot OTP page
export const getAdminForgotOtpPage = async (req, res) => {

    try {

        // Prevent browser caching
        res.set(
            "Cache-Control",
            "no-store, no-cache, must-revalidate, private"
        )

        res.set("Pragma", "no-cache")
        res.set("Expires", "0")


        // If admin is already logged in,
        // don't allow access to password recovery pages
        if (req.cookies.adminToken) {
            return res.redirect("/admin/dashboard")
        }


        const { email } = req.query


        // Check email
        if (!email) {

            setMessage(
                res,
                "error",
                "Invalid password recovery request"
            )

            return res.redirect("/admin/forgot-password")
        }


        // Find admin
        const admin = await Admin.findOne({
            email: email.trim().toLowerCase()
        })


        // Admin not found
        if (!admin) {

            setMessage(
                res,
                "error",
                "Admin account not found"
            )

            return res.redirect("/admin/forgot-password")
        }


        // Check whether OTP exists
        if (!admin.otp || !admin.otpExpiresAt) {

            setMessage(
                res,
                "error",
                "This verification request has expired. Please request a new OTP"
            )

            return res.redirect("/admin/forgot-password")
        }


        // Check OTP expiry
        if (admin.otpExpiresAt < new Date()) {

            // Clear expired OTP
            admin.otp = null
            admin.otpExpiresAt = null

            await admin.save()


            setMessage(
                res,
                "error",
                "Your OTP has expired. Please request a new one"
            )

            return res.redirect("/admin/forgot-password")
        }


        // Everything is valid

        return res.render("admin/otp", {
            email: admin.email
        })


    } catch (error) {

        console.error("Admin OTP page error:", error)

        setMessage(
            res,
            "error",
            "Something went wrong. Please try again"
        )

        return res.redirect("/admin/forgot-password")
    }
}

//verify admin forgot otp
export const verifyAdminForgotOtp = async (req, res) => {

    try {

        const { email, otp } = req.body


        //Check fields
        if (!email || !otp) {

            setMessage(res,"error","Please enter the OTP")

            return res.redirect(`/admin/forgot-otp?email=${encodeURIComponent(email || "")}`)
        }


        //find admin
        const admin = await Admin.findOne({email: email.trim().toLowerCase()})


        if (!admin) {

            setMessage(res,"error", "Admin account not found")

            return res.redirect("/admin/forgot-password")
        }


        //check OTP
        if (admin.otp !== otp ||!admin.otpExpiresAt ||admin.otpExpiresAt < new Date()) {

            setMessage(res,"error","Invalid or expired OTP")

            return res.redirect(`/admin/forgot-otp?email=${encodeURIComponent(email)}`)
        }


        //OTP verified
        admin.otp = null
        admin.otpExpiresAt = null

        await admin.save()


        const resetToken = generateAdminResetToken(admin._id)


        // Store reset JWT in cookie
        res.cookie("adminResetToken", resetToken, {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            maxAge: 10 * 60 * 1000,
            path: "/admin"
        })


        // Redirect to reset password page
        return res.redirect(`/admin/reset-password?email=${encodeURIComponent(admin.email)}`
)


    } catch (error) {

        console.error(
            "Admin OTP verification error:",
            error
        )

        setMessage(
            res,
            "error",
            "Unable to verify OTP"
        )

        return res.redirect("/admin/forgot-password")
    }
}



//Admin reset pswd page
export const getAdminResetPasswordPage = (req, res) => {

    //Prevent caching
    res.set("Cache-Control","no-store, no-cache, must-revalidate, private")

    res.set("Pragma", "no-cache")
    res.set("Expires", "0")


    //reset token from cookie
    const resetToken = req.cookies.adminResetToken


    if (!resetToken) {

        setMessage(res,"error","Please verify the OTP before setting your password")

        return res.redirect("/admin/forgot-password")
    }


    //Verify reset JWT
    let decoded

    try {

        decoded = jwt.verify(resetToken,process.env.JWT_SECRET)

    } catch (error) {

        res.clearCookie("adminResetToken", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/admin"
        })


        setMessage(res,"error","Password reset request has expired. Please verify OTP again")

        return res.redirect("/admin/forgot-password")
    }


    if (decoded.purpose !== "admin-password-reset") {

        res.clearCookie("adminResetToken", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/admin"
        })


        setMessage(res,"error","Invalid password reset request")

        return res.redirect("/admin/forgot-password")
    }


    // Find admin using the ID stored inside JWT
    Admin.findById(decoded.adminId)
        .then(admin => {

            if (!admin) {

                res.clearCookie("adminResetToken", {
                    httpOnly: true,
                    secure: false,
                    sameSite: "lax",
                    path: "/admin"
                })


                setMessage(res,"error","Admin account not found")

                return res.redirect("/admin/forgot-password")
            }


            // Render reset password page
            return res.render("admin/resetPassword", {email: admin.email})
        })
        .catch(error => {

            console.error("Admin reset password page error:",error)

            setMessage(res,"error","Unable to open password reset page")

            return res.redirect("/admin/forgot-password")
        })
}



//Reset admin pswd
export const resetAdminPassword = async (req, res) => {

    try {

        const {email,password,confirmPassword} = req.body


        //check fields
        if (!email || !password || !confirmPassword) {

            setMessage(res,"error","All fields are required")

            return res.redirect(`/admin/reset-password?email=${encodeURIComponent(email || "")}`)
        }


        //Reset token
        const resetToken = req.cookies.adminResetToken


        if (!resetToken) {

            setMessage(res,"error","Password reset request has expired. Please verify OTP again")

            return res.redirect("/admin/forgot-password")
        }


        // Verify reset JWT
        let decoded

        try {

            decoded = jwt.verify(
                resetToken,
                process.env.JWT_SECRET
            )

        } catch (error) {

            res.clearCookie("adminResetToken", {
                httpOnly: true,
                secure: false,
                sameSite: "lax",
                path: "/admin"
            })


            setMessage(res,"error","Password reset request has expired. Please verify OTP again")

            return res.redirect("/admin/forgot-password")
        }


        // Make sure token is specifically for password reset
        if (decoded.purpose !== "admin-password-reset") {

            res.clearCookie("adminResetToken", {
                httpOnly: true,
                secure: false,
                sameSite: "lax",
                path: "/admin"
            })


            setMessage(res,"error","Invalid password reset request")

            return res.redirect("/admin/forgot-password")
        }


        //password match
        if (password !== confirmPassword) {

            setMessage(res,"error","Passwords do not match")

            return res.redirect(`/admin/reset-password?email=${encodeURIComponent(email)}`)
        }


        // Password validation
        const passwordPattern = /^[A-Z](?=.*[a-z])(?=.*\d)(?=.*[@$!%*?&]).{7,}$/;

        if (!passwordPattern.test(password)) {

            setMessage(
                res,
                "error",
                "Password must start with an uppercase letter and contain a lowercase letter, number, special character, and at least 8 characters."
            );

            return res.redirect(
                `/reset-password?email=${encodeURIComponent(email)}`
            );

        }

        // Find admin using JWT adminId
        const admin = await Admin.findById(decoded.adminId)


        if (!admin) {

            res.clearCookie("adminResetToken", {
                httpOnly: true,
                secure: false,
                sameSite: "lax",
                path: "/admin"
            })


            setMessage(res,"error","Admin account not found")

            return res.redirect("/admin/forgot-password")
        }


        //Submitted email belongs to JWT admin
        if (admin.email.toLowerCase() !==email.trim().toLowerCase()) {

            setMessage(res,"error","Invalid password reset request")

            return res.redirect("/admin/forgot-password")
        }


        // Hash new pswd
        const hashedPassword = await bcrypt.hash(password,10)


        //Update pswd
        admin.password = hashedPassword


        // Clear OTP
        admin.otp = null
        admin.otpExpiresAt = null


        await admin.save()


        //Pswd reset token is no longer needed
        res.clearCookie("adminResetToken", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/admin"
        })


        // Prevent browser caching
        res.set("Cache-Control","no-store, no-cache, must-revalidate, private")
        res.set("Pragma", "no-cache")
        res.set("Expires", "0")


        setMessage(res,"success","Password reset successful. Please login")

        return res.redirect("/admin/login")


    } catch (error) {

        console.error("Admin reset password error:",error)


        setMessage(res,"error","Unable to reset password. Please try again")


        return res.redirect("/admin/forgot-password")
    }
}



//Admin Logout
export const adminLogout = (req, res) => {

    res.clearCookie("adminToken", {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/"
    })


    res.set("Cache-Control","no-store, no-cache, must-revalidate, private")
    res.set("Pragma", "no-cache")
    res.set("Expires", "0")


    return res.redirect("/admin/login")
}