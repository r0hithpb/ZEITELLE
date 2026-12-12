import {
    changeUserPassword,
    getUserProfile,
    getUserForEdit,
    updateUserProfile,
    addUserAddress,
    getUserAddressForEdit,
    updateUserAddress,
    deleteUserAddress,
    setUserDefaultAddress,
    changeUserEmail,
    verifyUserEmailChangeOtp,
    getUserForPasswordChange,
    uploadUserProfileImage,
    resendUserEmailChangeOtp
} from "../../services/user/userService.js";


import cloudinary from "../../config/cloudinary.js"

import { setMessage } from "../../utils/message.js"
import { lookupPincode } from "../../services/pincodeService.js"

import Wishlist from "../../models/wishlistModel.js"


// Redirect back to checkout only when the request came from checkout
const getAddressRedirect = (returnTo, checkoutData = {}) => {
    if (returnTo === "buy-now") {
        const params = new URLSearchParams({
            productId: checkoutData.productId || "",
            size: checkoutData.size || "",
            quantity: String(checkoutData.quantity || "")
        });

        return `/orders/buy-now?${params.toString()}`;
    }

    if (returnTo === "checkout") {
        return "/cart/checkout";
    }

    return "/profile";
};




export const getProfilePage = async (req, res) => {
    try {

        const user = await getUserProfile(req.userId);

        return res.render("user/profile", {
            user
        });

    } catch (error) {

        console.error("Get profile error:", error);

        setMessage(res, "error", error.message || "Something went wrong");

        return res.redirect("/profile");
    }
};




export const getEditProfilePage = async (req, res) => {
    try {

        const user = await getUserForEdit(req.userId);

        return res.render("user/editProfile", {
            user
        });

    } catch (error) {

        console.error("Edit profile page error:", error);

        setMessage(res, "error", error.message || "Something went wrong");

        return res.redirect("/profile/edit");
    }
};




//Update Profile
export const updateProfile = async (req, res) => {
    try {

        await updateUserProfile(req.userId, req.body);

        setMessage(
            res,
            "success",
            "Profile updated successfully"
        );

        return res.redirect("/profile");

    } catch (error) {

        console.error("Update profile error:", error);

        setMessage(
            res,
            "error",
            error.message || "Failed to update profile"
        );

        // Send the user back to the edit form so they can correct it
        return res.redirect("/profile/edit");
    }
};






export const getAddress = async(req,res)=>{
    try{
        const user = await User.findById(req.userId)

        if(!user){
            setMessage(res,"error", "User not found")
            return res.redirect("/profile")
        }
    }catch(error){
        console.error("Get address error:",error)

        setMessage(res,"error", "Something went wrong")
        return res.redirect("/profile")
    }
}


export const getAddAddressPage = async (req, res) => {
    try {
        const returnTo = ["checkout", "buy-now"].includes(req.query.returnTo)
            ? req.query.returnTo
            : "";

        return res.render("user/addressForm", {
            address: null,
            isEdit: false,
            returnTo,
            productId: req.query.productId || "",
            size: req.query.size || "",
            quantity: req.query.quantity || ""
        });

    } catch (error) {
        console.error("Add address page error:", error);
        setMessage(res, "error", "Something went wrong");
        return res.redirect("/profile");
    }
};



export const addAddress = async (req, res) => {
    const {
        returnTo,
        productId,
        size,
        quantity
    } = req.body;

    const validReturnTo = ["checkout", "buy-now"].includes(returnTo)
        ? returnTo
        : "";

    const checkoutData = { productId, size, quantity };

    try {
        await addUserAddress(req.userId, req.body);

        setMessage(
            res,
            "success",
            "Your new delivery address has been added successfully."
        );

        console.log("ADDRESS SUCCESS COOKIE SET");

        return res.redirect(
            getAddressRedirect(validReturnTo, checkoutData)
        );

    } catch (error) {
        console.error("Add address error:", error);

        setMessage(
            res,
            "error",
            error.message || "Failed to add address"
        );

        const params = new URLSearchParams({
            returnTo: validReturnTo,
            productId: productId || "",
            size: size || "",
            quantity: quantity || ""
        });

        return res.redirect(`/profile/addresses/add?${params.toString()}`);
    }
};





export const getEditAddressPage = async (req, res) => {
    try {
        const returnTo = ["checkout", "buy-now"].includes(req.query.returnTo)
            ? req.query.returnTo
            : "";

        const address = await getUserAddressForEdit(
            req.userId,
            req.params.id
        );

        return res.render("user/addressForm", {
            address,
            isEdit: true,
            returnTo,
            productId: req.query.productId || "",
            size: req.query.size || "",
            quantity: req.query.quantity || ""
        });

    } catch (error) {
        console.error("Edit address page error:", error);

        setMessage(
            res,
            "error",
            error.message || "Something went wrong"
        );

        return res.redirect("/profile");
    }
};






export const editAddress = async (req, res) => {
    const {
        returnTo,
        productId,
        size,
        quantity
    } = req.body;

    const validReturnTo = ["checkout", "buy-now"].includes(returnTo)
        ? returnTo
        : "";

    const checkoutData = { productId, size, quantity };

    try {
        await updateUserAddress(
            req.userId,
            req.params.id,
            req.body
        );

        setMessage(
            res,
            "success",
            "Your delivery address has been updated successfully."
        );

        return res.redirect(
            getAddressRedirect(validReturnTo, checkoutData)
        );

    } catch (error) {
        console.error("Edit address error:", error);

        setMessage(
            res,
            "error",
            error.message || "Failed to update address"
        );

        const params = new URLSearchParams({
            returnTo: validReturnTo,
            productId: productId || "",
            size: size || "",
            quantity: quantity || ""
        });

        return res.redirect(
            `/profile/addresses/edit/${req.params.id}?${params.toString()}`
        );
    }
};






export const deleteAddress = async (req, res) => {
    try {

        await deleteUserAddress(
            req.userId,
            req.params.id
        );

        setMessage(res, "success", "Address deleted successfully");

        return res.redirect("/profile");

    } catch (error) {

        console.error("Delete address error:", error);

        setMessage(
            res,
            "error",
            error.message || "Failed to delete address"
        );

        return res.redirect("/profile");
    }
};







export const setDefaultAddress = async (req, res) => {
    try {

        await setUserDefaultAddress(
            req.userId,
            req.params.id
        );

        setMessage(
            res,
            "success",
            "Default address updated successfully"
        );

        return res.redirect("/profile");

    } catch (error) {

        console.error("Set default address error:", error);

        setMessage(
            res,
            "error",
            error.message || "Something went wrong"
        );

        return res.redirect("/profile");
    }
};









export const changeEmail = async (req, res) => {
    try {
        const email = await changeUserEmail(req.userId, req.body);

        setMessage(res, "success", "OTP sent successfully to your new email.");

        return res.redirect(
            `/email-change-otp?email=${encodeURIComponent(email)}`
        );

    } catch (error) {
        setMessage(res, "error", error.message);
        return res.redirect("/profile/change-email");
    }
};







//email change page
export const getChangeEmailPage = async (req, res) => {
    try {
        const user = await getUserProfile(req.userId);

        res.render("user/changeEmail", { user });

    } catch (error) {
        setMessage(res, "error", error.message);
        res.redirect("/profile");
    }
};




//Change email

export const getEmailChangeOtpPage = async (req,res)=>{
    try {

        const {email} = req.query

        if(!email){
            return res.redirect("/profile/change-email")
        }

        res.render("user/emailChangeOtp", {
            email
        })

    }catch(error){
        console.error(
            "Email change OTP page error", error
        )

        setMessage(res,"error", "Something went wrong")
        return res.redirect("/profile/change-email")
    }
}




export const verifyEmailChangeOtp = async (req, res) => {
    try {
        await verifyUserEmailChangeOtp(req.userId, req.body.otp);

        return res.status(200).json({
            success: true,
            message: "Email changed successfully."
        });

    } catch (error) {
        return res.status(400).json({
            success: false,
            message: error.message
        });
    }
};





export const resendEmailChangeOtp = async (req, res) => {
    try {
        const email = await resendUserEmailChangeOtp(req.userId);

        return res.status(200).json({
            success: true,
            message: `A new OTP has been sent to ${email}.`
        });

    } catch (error) {
        console.error("Resend email change OTP error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Unable to resend OTP."
        });
    }
};






export const changePassword = async (req, res) => {
    console.log(
        "CHANGE PASSWORD FIELD NAMES:",
        Object.keys(req.body || {})
    );

    try {

        await changeUserPassword(req.userId, req.body);

        setMessage(res, "success", "Password changed successfully.");

        return res.redirect("/profile");

    } catch (error) {

        console.error("Change password error:", error);

        setMessage(
            res,
            "error",
            error.message || "Failed to change password."
        );

        return res.redirect("/profile/change-password");
    }
};





export const getChangePasswordPage = async (req, res) => {
    try {
        const user = await getUserForPasswordChange(req.userId);

        res.render("user/changePassword", { user });

    } catch (error) {
        setMessage(res, "error", error.message);
        res.redirect("/profile");
    }
};




export const uploadProfileImage = async (req, res) => {
    try {
        if (!req.file) {
            throw new Error("Please select an image.");
        }

        await uploadUserProfileImage(req.userId, req.file.buffer);

        setMessage(res, "success", "Profile image updated successfully.");

        return res.redirect("/profile");

    } catch (error) {
        setMessage(res, "error", error.message);
        return res.redirect("/profile");
    }
};



// GET /api/pincode/:pincode
// Used by the address form to check a PIN code while the user types.
export const checkPincode = async (req, res) => {

    const pincode = String(req.params.pincode || "").trim();

    if (!/^[1-9][0-9]{5}$/.test(pincode)) {
        return res.status(400).json({
            success: false,
            valid: false,
            message: "Enter a valid 6-digit PIN code (the first digit cannot be 0)."
        });
    }

    try {
        const info = await lookupPincode(pincode);

        if (!info.valid) {
            return res.json({
                success: true,
                valid: false,
                message: "This PIN code does not exist. Please enter a valid Indian PIN code."
            });
        }

        return res.json({
            success: true,
            valid: true,
            pincode: info.pincode,
            state: info.state,
            district: info.district,
            areas: info.areas
        });

    } catch (error) {
        return res.status(503).json({
            success: false,
            valid: false,
            unavailable: true,
            message: error.message || "Unable to verify the PIN code right now."
        });
    }
};