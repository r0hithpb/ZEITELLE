import bcrypt from "bcrypt";
import User from "../../models/userModel.js"
import Referral from "../../models/referralModel.js";
import { sendOtpEmail } from "../../services/emailService.js";
import { generateToken } from "../../utils/jwt.js";
import { setMessage } from "../../utils/message.js";
import {
    ensureReferralCredentials,
    processSignupReferralReward
} from "../../services/referralService.js";


//signup page
export const getSignupPage = (req,res)=>{
    return res.render("user/signup")
}





//Login Page
export const getLoginPage = (req,res)=>{
    res.render("user/login")
}

//Forgot Password
export const getForgotPasswordPage = (req,res)=>{
    res.render("user/forgotPassword")
}

//Forget Password - Send OTP
export const postForgotPassword = async(req,res)=>{
    try{
        const {email} = req.body

        //check email
        if(!email){
            setMessage(res,"error", "Please enter your email")
            return res.redirect("/forgot-password")
        }

        //Clean email
        const cleanEmail = email.trim().toLowerCase()

        //Find User
        const user = await User.findOne({email: cleanEmail})

        //User not found
        if(!user){
            setMessage(res,"error", "No account found with this email address")
            return res.redirect("/forgot-password")
        }

        //Generate OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString()

        //OTP expires after 1m
        const otpExpiresAt = new Date(Date.now() + 60 * 1000)

        //Save OTP
        user.otp = otp
        user.otpExpiresAt = otpExpiresAt

        await user.save()

        //Send OTP email
        await sendOtpEmail(cleanEmail,otp)

        //Go to OTP page
        return res.redirect(`/forgot-otp?email=${encodeURIComponent(cleanEmail)}`)
        
    }catch(error){
        console.error("Forgot password error:", error)
        setMessage(res,"error", "Something went wrong. Please try again")
        return res.redirect("/forgot-password")
    }
}





// Forgot Password OTP Page
export const getForgotOtpPage = async (req, res) => {
    try {
        const email = req.query.email?.trim().toLowerCase();

        if (!email) {
            return res.redirect("/forgot-password");
        }

        const user = await User.findOne({ email });

        if (!user || !user.otpExpiresAt) {
            return res.redirect("/forgot-password");
        }

        return res.render("user/forgotOtp", {
            email,
            otpExpiresAt: user.otpExpiresAt.getTime()
        });

    } catch (error) {
        console.error("Forgot OTP page error:", error);
        return res.redirect("/forgot-password");
    }
};




//Send OTP
export const sendOtp = async(req,res)=>{

    try{

        let {
            firstName,
            lastName,
            email,
            password,
            confirmPassword,
            terms,
            referralCode
        } = req.body


        //Check req fields
        if(!firstName || !lastName || !email || !password || !confirmPassword || !terms){
            setMessage(res, "error", "Please complete all fields and accept the terms.")
            return res.redirect("/signup")
        }

        //Clean input values
        firstName = firstName.trim()
        lastName = lastName.trim()
        email = email.trim().toLowerCase()
        referralCode = referralCode?.trim().toUpperCase() || "";

        // Get referral token from shared referral link
        const referralToken = req.cookies?.referralToken || "";

        //Validate names
        const namePattern = /^[A-Za-z]+(?: [A-Za-z]+)*$/;

        if(!namePattern.test(firstName) || !namePattern.test(lastName)){
            setMessage(res, "error", "Please enter valid first and last names.")
            return res.redirect("/signup")
        }

        //Validate email
        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if(!emailPattern.test(email)){
            setMessage(res, "error", "Please enter a valid email address.")
            return res.redirect("/signup")
        }

        const passwordPattern = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/

        if(!passwordPattern.test(password)){
            setMessage(res, "error", "Password must contain at least 8 characters, letters, numbers and a special character.")

            return res.redirect("/signup")
        }

        //Check pswd
        if(password !== confirmPassword){
            setMessage(res, "error", "Password do not match.")
            return res.redirect("/signup")
        }


        //Check existing usr
        const existingUser = await User.findOne({email})

        if(existingUser && existingUser.isVerified){
            setMessage(res, "error", "This email is already registered")
            return res.redirect("/signup")
        }

        // Validate referral details
        let pendingReferralCode = null;
        let pendingReferralToken = null;
        let pendingReferralMethod = null;

        if (referralCode) {

            // Manual referral code takes priority
            const referrer = await User.findOne({
                referralCode,
                isVerified: true,
                isBlocked: false
            });

            if (!referrer) {
                setMessage(res, "error", "Invalid referral code.");
                return res.redirect("/signup");
            }

            if (referrer.email === email) {
                setMessage(res, "error", "You cannot use your own referral code.");
                return res.redirect("/signup");
            }

            pendingReferralCode = referralCode;
            pendingReferralMethod = "CODE";

        } else if (referralToken) {

            // Validate referral link token.
            const referrer = await User.findOne({
                referralToken,
                isVerified: true,
                isBlocked: false
            });

            if (referrer && referrer.email !== email) {
                pendingReferralToken = referralToken;
                pendingReferralMethod = "LINK";
            } else {
                res.clearCookie("referralToken", { path: "/" });
            }
        }

        console.log(
            `[REFERRAL] Signup form for ${email}: code typed = "${referralCode || ""}", link cookie = ${referralToken ? "yes" : "no"}, saved method = ${pendingReferralMethod || "NONE"}`
        );

        //Hash pswd
        const hashedPassword = await bcrypt.hash(password, 10)

        //Generate OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString()

        //OTP expires after 1 min
        const otpExpiresAt = new Date(Date.now() + 60 * 1000)

        let user 

        //Update exisiting unverified user
        if(existingUser){
            existingUser.firstName = firstName;
            existingUser.lastName = lastName;
            existingUser.password = hashedPassword;
            existingUser.otp = otp;
            existingUser.otpExpiresAt = otpExpiresAt
            existingUser.pendingReferralCode = pendingReferralCode;
            existingUser.pendingReferralToken = pendingReferralToken;
            existingUser.pendingReferralMethod = pendingReferralMethod;

            user = await existingUser.save()
        }else{


            //create nw unverified usr
            user = await User.create({
                firstName,
                lastName,
                email,
                password: hashedPassword,
                otp,
                otpExpiresAt,
                isVerified: false,
                pendingReferralCode,
                pendingReferralToken,
                pendingReferralMethod
            })
        }


        // Send OTP email. If sending fails, tell the user clearly
        try {
            await sendOtpEmail(email, otp);
        } catch (mailError) {
            console.error("Signup OTP email could not be sent:", mailError.message);

            setMessage(res, "error", "We could not send the verification email. Please check your email address and try again.")
            return res.redirect("/signup")
        }

        //Success message
        setMessage(res, "success", "Verification code sent successfully. Please check your email.")

        return res.redirect(`/verify-otp?email=${encodeURIComponent(email)}`)



    }catch(error){

        console.error("Signup OTP error:", error)

        // Duplicate key (for example an old null referralCode index problem)
        if (error.code === 11000) {
            console.error("Duplicate key details:", error.keyValue)
            setMessage(res, "error", "Unable to create your account right now. Please try again.")
            return res.redirect("/signup")
        }

        setMessage(res, "error", "Unable to send verification code. Please try again.")
        return res.redirect("/signup")

    }

}





export const getVerifyOtpPage = async(req,res)=>{

    try{

        const email = req.query.email?.trim().toLowerCase()

        if(!email){
            setMessage(res, "error", "Please enter your signup details first.")
            return res.redirect("/signup")
        }

        const user = await User.findOne({email})

        if(!user || user.isVerified){
            setMessage(res, "error", "Please create an account first.")
            return res.redirect("/signup")
        }

        return res.render("user/verifyOtp", {
            email,
            otpExpiresAt: user.otpExpiresAt? user.otpExpiresAt.getTime() : null
        })

    }catch(error){

        console.error("Get signup verification page error:", error)

        setMessage(res, "error", "Something went wrong.")
        return res.redirect("/signup")

    }
}


// Verify Signup OTP

export const verifySignupOtp = async (req, res) => {
    try {
        const { email, otp } = req.body;

        if (!email || !otp) {
            setMessage(res, "error", "Please enter your verification code.");
            return res.redirect(
                `/verify-otp?email=${encodeURIComponent(email || "")}`
            );
        }

        // Normalize submitted values
        const cleanEmail = email.trim().toLowerCase();
        const cleanOtp = otp.trim();

        // Validate OTP format
        if (!/^\d{6}$/.test(cleanOtp)) {
            setMessage(res, "error", "Please enter a valid 6-digit OTP.");
            return res.redirect(
                `/verify-otp?email=${encodeURIComponent(cleanEmail)}`
            );
        }

        // Find user
        const user = await User.findOne({ email: cleanEmail });

        if (!user) {
            setMessage(res, "error", "Account not found. Please sign up again.");
            return res.redirect("/signup");
        }

        // Check whether already verified
        if (user.isVerified) {
            setMessage(res, "success", "Your account is already verified.");
            return res.redirect("/login");
        }


        // Check OTP match
        if (!user.otp || user.otp !== cleanOtp) {
            setMessage(res, "error", "Invalid verification code.");
            return res.redirect(
                `/verify-otp?email=${encodeURIComponent(cleanEmail)}`
            );
        }

        // Check OTP expiry
        if (!user.otpExpiresAt || user.otpExpiresAt < new Date()) {
            setMessage(res, "error", "OTP has expired. Please request a new one.");
            return res.redirect(
                `/verify-otp?email=${encodeURIComponent(cleanEmail)}`
            );
        }

        // Verify account
        user.isVerified = true;
        user.otp = null;
        user.otpExpiresAt = null;

        await user.save();

        // Generate referral code and referral token
        await ensureReferralCredentials(user);


        console.log(
            `[REFERRAL] OTP verified for ${user.email}. Saved referral method: ${user.pendingReferralMethod || "NONE (no code was saved at signup)"}`
        );

        // Create referral record after successful OTP verification
        if (user.pendingReferralMethod) {

            try {

                let referrer = null;
                let usedReferralCode = null;

                if (user.pendingReferralMethod === "CODE") {

                    referrer = await User.findOne({
                        referralCode: user.pendingReferralCode,
                        isVerified: true,
                        isBlocked: false
                    });

                    usedReferralCode = user.pendingReferralCode;

                } else if (user.pendingReferralMethod === "LINK") {

                    referrer = await User.findOne({
                        referralToken: user.pendingReferralToken,
                        isVerified: true,
                        isBlocked: false
                    });

                    usedReferralCode = referrer?.referralCode;
                }

                if (
                    referrer &&
                    referrer._id.toString() !== user._id.toString() &&
                    usedReferralCode
                ) {

                    const existingReferral = await Referral.findOne({
                        referredUser: user._id
                    });

                    if (!existingReferral) {

                        await Referral.create({
                            referrer: referrer._id,
                            referredUser: user._id,
                            referralCode: usedReferralCode,
                            referralMethod: user.pendingReferralMethod,
                            status: "PENDING"
                        });

                    }
                }

                if (!referrer) {
                    console.log(
                        "[REFERRAL] Referrer not found, blocked or not verified. Referral skipped."
                    );
                }

                // Pay the signup rewards: credits both wallets right away
                // (does nothing when REFERRAL_REWARD_TRIGGER=DELIVERY)
                console.log(
                    `[REFERRAL] ${user.email} verified. Method: ${user.pendingReferralMethod}`
                );

                const rewarded = await processSignupReferralReward(user._id);

                console.log(
                    "[REFERRAL] Result:",
                    rewarded
                        ? `status ${rewarded.status}, referrer ${rewarded.referrerRewardStatus}, new user ${rewarded.referredRewardStatus}`
                        : "nothing paid (no pending referral, or trigger is DELIVERY)"
                );

            } catch (referralError) {

                console.error(
                    "Referral attribution error:",
                    referralError
                );

            } finally {

                // Clear temporary referral information
                user.pendingReferralCode = null;
                user.pendingReferralToken = null;
                user.pendingReferralMethod = null;

                await user.save();
            }
        }

        // Generate JWT
        const token = generateToken(user._id);

        // Set JWT cookie
        res.cookie("token", token, {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            maxAge: 24 * 60 * 60 * 1000,
            path: "/"
        });

        // Clear temporary referral link cookie
        res.clearCookie("referralToken", {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/"
        });

        setMessage(
            res,
            "success",
            "Account created successfully. Welcome to ZEITELLE."
        );

        return res.redirect("/");

    } catch (error) {
        console.error("Signup OTP verification error:", error);

        setMessage(res, "error", "Something went wrong. Please try again.");
        return res.redirect("/signup");
    }
};






// Verify Forgot Password OTP
export const verifyForgotOtp = async (req, res) => {
    try {
        const { email, otp } = req.body;

        // Check required fields
        if (!email || !otp) {
            return res.status(400).json({
                success: false,
                message: "Email and OTP are required."
            });
        }

        // Clean input
        const cleanEmail = email.trim().toLowerCase();
        const cleanOtp = otp.trim();

        // Validate OTP format
        if (!/^\d{6}$/.test(cleanOtp)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid 6-digit OTP."
            });
        }

        // Find user
        const user = await User.findOne({
            email: cleanEmail
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "No account found with this email address."
            });
        }

        // Check OTP expiry
        if (!user.otpExpiresAt || user.otpExpiresAt < new Date()) {
            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new OTP."
            });
        }

        // Check OTP
        if (!user.otp || user.otp !== cleanOtp) {
            return res.status(400).json({
                success: false,
                message: "Invalid OTP. Please try again."
            });
        }

        // OTP verified
        return res.status(200).json({
            success: true,
            message: "OTP verified successfully.",
            redirectUrl: `/reset-password?email=${encodeURIComponent(cleanEmail)}`
        });

    } catch (error) {
        console.error("Verify forgot OTP error:", error);

        return res.status(500).json({
            success: false,
            message: "Something went wrong. Please try again."
        });
    }
};





 
// Reset Password Page
export const getResetPasswordPage = (req, res) => {

    const email = req.query.email?.trim().toLowerCase();

    if (!email) {
        return res.redirect("/forgot-password");
    }

    return res.render("user/resetPassword", {
        email
    });
};






//Reset Password
export const resetPassword = async(req,res)=>{
    try{
        const{
            email,
            password,
            confirmPassword
        } = req.body

        //check field
        if(!email || !password || !confirmPassword){
            setMessage(res,"error", "All fields are required")
            return res.redirect("/forgot-password")
        }

        //check Password match
        if(password !== confirmPassword){
            setMessage(res,"error", "Password do not match")
            return res.redirect(`/forgot-otp?email=${encodeURIComponent(email)}`)
        }

        //password length
        if(password.length < 6){
            setMessage(res,"error", "Password must have at least 6 characters")
            return res.redirect(`/forgot-otp?email=${encodeURIComponent(email)}`)
        }

        //Find user
        const user = await User.findOne({
            email: email.trim().toLowerCase() 
        })

        if(!user){
            setMessage(res,"error", "User not found")
            return res.redirect(`/forgot-password`)
        }

        //Hash New Password
        const hashedPassword = await bcrypt.hash(password,10)

        //save new password
        user.password = hashedPassword

        //clear OTP
        user.otp = null
        user.otpExpiresAt = null

        await user.save()

        //success
        setMessage(res,"success", "Password change successfull. Please login in with your new password")
        return res.redirect("/login")

    }catch(error){
        console.error(
            "Reset Password error:",
            error
        )
        setMessage(res,"error", "Something went wrong. Please try again")
        return res.redirect("/login")
    }
}




//Resend OTP

export const resendOtp = async (req, res) => {
    try {
        const cleanEmail = req.body.email?.trim().toLowerCase();

        if (!cleanEmail) {
            return res.status(400).json({
                success: false,
                message: "Email is required"
            });
        }

        const user = await User.findOne({ email: cleanEmail });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Please create your account first."
            });
        }

        if (user.isVerified) {
            return res.status(400).json({
                success: false,
                message: "Email is already verified."
            });
        }

        const otp = Math.floor(
            100000 + Math.random() * 900000
        ).toString();

        const otpExpiresAt = new Date(Date.now() + 60 * 1000);

        user.otp = otp;
        user.otpExpiresAt = otpExpiresAt;

        await user.save();

        await sendOtpEmail(cleanEmail, otp);

        return res.json({
            success: true,
            message: "OTP has been sent successfully.",
            otpExpiresAt: otpExpiresAt.getTime()
        });

    } catch (error) {
        console.error("Resend Signup OTP error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to resend OTP. Please try again."
        });
    }
};







// Resend Forgot Password OTP
export const resendForgotPasswordOtp = async (req, res) => {
    try {

        // Get email from request
        const cleanEmail = req.body.email?.trim().toLowerCase();

        if (!cleanEmail) {
            return res.redirect("/forgot-password");
        }

        // Find user
        const user = await User.findOne({ email: cleanEmail });

        if (!user) {
            return res.redirect("/forgot-password");
        }

        // Generate new 6-digit OTP
        const otp = Math.floor(
            100000 + Math.random() * 900000
        ).toString();

        // Set OTP expiry to 60 seconds
        const otpExpiresAt = new Date(Date.now() + 60 * 1000);

        // Save new OTP
        user.otp = otp;
        user.otpExpiresAt = otpExpiresAt;

        await user.save();

        // Send OTP to email
        await sendOtpEmail(cleanEmail, otp);

        // Return to OTP verification page
        return res.redirect(
            `/forgot-otp?email=${encodeURIComponent(cleanEmail)}`
        );

    } catch (error) {

        console.error("Resend forgot password OTP error:", error);

        return res.redirect("/forgot-password");
    }
};







//LOGOUT
export const logout = async(req,res)=>{
    try{
        res.clearCookie("token", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/"
        })

        setMessage(res,"success", "Logged out successfully")
        return res.redirect("/login")

    }catch(error){
        console.error("Logout error:",error)

        setMessage(res,"error", "Failed to logout")
        return res.redirect("/")
    }
}


//Login
export const postLogin = async(req,res)=>{
    try{
        
        const {email, password} = req.body

        //Validation
        if(!email || !password){
            setMessage(res,"error", "Email and password are required")
            return res.redirect("/login")
        }

        //Find user
        const user = await User.findOne({
            email: email.toLowerCase().trim()
        })

        if(!user){
            setMessage(res,"error","Invalid email or password")
            return res.redirect("/login")
        }

        //Check if user is blocked
        if(user.isBlocked){
            setMessage(res,"error", "Your account has been blocked. Please contact support")
            return res.redirect("/login")
        }


        //Check pswd exists
        if(!user.password){
            setMessage(res,"error", "Invalid email or password")

            return res.redirect("/login")
        }

        //Compare Pswd
        const isPasswordCorrect = await bcrypt.compare(password, user.password)


        if(!isPasswordCorrect){
            setMessage(res,"error", "Invalid email or password")

            return res.redirect("/login")
        }

        //Check email verification
        if(!user.isVerified){
            setMessage(res,"error", "Please verify email before logging in.")

            return res.redirect(`/verify-otp?email=${encodeURIComponent(user.email)}`)
        }

        //Generate JWT
        const token = generateToken(user._id)

        //Set JWT Cookie
        res.cookie("token", token,{
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            maxAge: 24 * 60 * 60 * 1000,
            path: "/"
        })

        //Login success
        setMessage(res,"success", "Login successfull")

        return res.redirect("/")

    }catch(error){
        console.error("Login error", error)

        setMessage(res,"error", "Something went wrong. Please try again")

        return res.redirect("/login")
    }
}