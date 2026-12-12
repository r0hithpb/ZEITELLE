import User from "../../models/userModel.js";
import bcrypt from "bcrypt";
import { randomInt } from "node:crypto";
import { sendOtpEmail } from "../emailService.js";
import cloudinary from "../../config/cloudinary.js";
import { lookupPincode, canonicalState } from "../pincodeService.js";
import { normalizeIndianMobile } from "../../utils/phone.js";





// Validate a person's name (first name / last name)
// Allowed: letters only, with single spaces between words.
// Not allowed: underscores, numbers, symbols, leading/trailing/double spaces.
const validatePersonName = (value, label) => {

    // Trim and collapse repeated spaces: "John   Doe" -> "John Doe"
    const name = String(value ?? "").trim().replace(/\s+/g, " ");

    if (!name) {
        throw new Error(`${label} is required.`);
    }

    if (name.includes("_")) {
        throw new Error(`${label} cannot contain an underscore (_).`);
    }

    if (name.length < 3) {
        throw new Error(`${label} must be at least 3 characters.`);
    }

    if (name.length > 30) {
        throw new Error(`${label} cannot exceed 30 characters.`);
    }

    if (/\d/.test(name)) {
        throw new Error(`${label} cannot contain numbers.`);
    }

    if (!/^[A-Za-z]+(?: [A-Za-z]+)*$/.test(name)) {
        throw new Error(`${label} can only contain letters and single spaces.`);
    }

    return name;
};



// Validate Indian PIN code
const validateIndianPincode = (pincode) => {

    const cleanPincode = String(pincode ?? "").trim();

    const pincodeRegex = /^[1-9][0-9]{5}$/;

    if (!pincodeRegex.test(cleanPincode)) {
        throw new Error(
            "Invalid Indian PIN code. Please enter a valid 6-digit PIN code."
        );
    }

    return cleanPincode;
};



// Check the PIN code really exists (India Post API) and belongs to the chosen state
const verifyPincodeWithApi = async (pincode, state) => {

    // Throws a friendly error if the PIN service cannot be reached
    const info = await lookupPincode(pincode);

    if (!info.valid) {
        throw new Error(
            "This PIN code does not exist. Please enter a valid Indian PIN code."
        );
    }

    const selectedState = canonicalState(state);

    if (info.state && selectedState && info.state !== selectedState) {
        throw new Error(
            `PIN code ${pincode} belongs to ${info.state}, not ${state}.`
        );
    }

    return info;
};



// Validate Indian mobile number (accepts +91 / 0 prefixes, spaces, dashes)
// and return it as a plain 10-digit number
const validateIndianPhone = (phone) => {

    const validPhone = normalizeIndianMobile(phone);

    if (!validPhone) {
        throw new Error(
            "Invalid phone number. Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8 or 9."
        );
    }

    return validPhone;
};





// Change user password
export const changeUserPassword = async (
    userId,
    {
        currentPassword,
        newPassword,
        confirmPassword
    }
) => {

    // 1. Check required fields
    if (!currentPassword || !newPassword || !confirmPassword) {
        throw new Error("All password fields are required.");
    }

    // 2. Check password confirmation
    if (newPassword !== confirmPassword) {
        throw new Error("New passwords do not match.");
    }

    // 3. Validate password strength
    const passwordPattern =
        /^(?=.*[a-z])(?=.*\d)(?=.*[@$!%*?&])[A-Z].{7,}$/;

    if (newPassword.length < 8) {
        throw new Error(
            "New password must contain at least 8 characters."
        );
    }

    if (!passwordPattern.test(newPassword)) {
        throw new Error(
            "Password must start with an uppercase letter and include a lowercase letter, a number and a special character."
        );
    }

    // 4. Find user
    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found.");
    }

    // 5. Prevent Google accounts from changing password here
    if (user.googleId) {
        throw new Error(
            "Google accounts cannot change their password here."
        );
    }

    // 6. Check whether account has a password
    if (!user.password) {
        throw new Error(
            "Your account does not have a password."
        );
    }

    // 7. Verify current password
    const isPasswordCorrect = await bcrypt.compare(
        currentPassword,
        user.password
    );

    if (!isPasswordCorrect) {
        throw new Error("Current password is incorrect.");
    }

    // 8. Prevent using the same password
    if (currentPassword === newPassword) {
        throw new Error(
            "New password must be different from your current password."
        );
    }

    // 9. Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // 10. Update password
    user.password = hashedPassword;

    await user.save();

    return true;
};



// Get user profile
export const getUserProfile = async (userId) => {

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    return user;
};




// Get user details for editing profile
export const getUserForEdit = async (userId) => {

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    return user;
};


// Update user profile
export const updateUserProfile = async (
    userId,
    { firstName, lastName, phone }
) => {

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    // Validate names before saving (throws a readable error if invalid)
    user.firstName = validatePersonName(firstName, "First name");
    user.lastName = validatePersonName(lastName, "Last name");
    user.phone = phone;

    await user.save();

    return user;
};



// Add new address
export const addUserAddress = async (userId, addressData) => {

    const {
        fullName,
        phone,
        street,
        city,
        state,
        pincode,
        isDefault
    } = addressData;

    const validPhone = validateIndianPhone(phone);

    const validPincode = validateIndianPincode(pincode);

    // Reject PIN codes that do not exist (India Post API)
    await verifyPincodeWithApi(validPincode, state);

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    // First address is automatically default
    const shouldBeDefault =
        user.address.length === 0 || isDefault === "on";

    // Remove existing default if necessary
    if (shouldBeDefault) {
        user.address.forEach(address => {
            address.isDefault = false;
        });
    }

    user.address.push({
        fullName,
        phone: validPhone,
        street,
        city,
        state,
        pincode: validPincode,
        isDefault: shouldBeDefault
    });

    await user.save();

    return user;
};


// Get address for editing
export const getUserAddressForEdit = async (userId, addressId) => {

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    const address = user.address.id(addressId);

    if (!address) {
        throw new Error("Address not found");
    }

    return address;
};


// Update existing address
export const updateUserAddress = async (
    userId,
    addressId,
    addressData
) => {

    const {
        fullName,
        phone,
        street,
        city,
        state,
        pincode,
        isDefault
    } = addressData;


    const validPhone = validateIndianPhone(phone);

    const validPincode = validateIndianPincode(pincode);

    // Reject PIN codes that do not exist (India Post API)
    await verifyPincodeWithApi(validPincode, state);

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    const address = user.address.id(addressId);

    if (!address) {
        throw new Error("Address not found");
    }

    // Update address details
    address.fullName = fullName;
    address.phone = validPhone;
    address.street = street;
    address.city = city;
    address.state = state;
    address.pincode = validPincode;

    // Make this address default if requested
    if (isDefault === "on") {

        user.address.forEach(item => {
            item.isDefault = false;
        });

        address.isDefault = true;
    }

    await user.save();

    return user;
};


// Delete address
export const deleteUserAddress = async (userId, addressId) => {

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    const address = user.address.id(addressId);

    if (!address) {
        throw new Error("Address not found");
    }

    const wasDefault = address.isDefault;

    address.deleteOne();

    // If the deleted address was default,
    // make the first remaining address default
    if (wasDefault && user.address.length > 0) {

        user.address.forEach(item => {
            item.isDefault = false;
        });

        user.address[0].isDefault = true;
    }

    await user.save();

    return user;
};


// Set default address
export const setUserDefaultAddress = async (userId, addressId) => {

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found");
    }

    const address = user.address.id(addressId);

    if (!address) {
        throw new Error("Address not found");
    }

    // Remove default status from all addresses
    user.address.forEach(item => {
        item.isDefault = false;
    });

    // Set selected address as default
    address.isDefault = true;

    await user.save();

    return user;
};




export const changeUserEmail = async (userId, { newEmail, confirmEmail }) => {
    if (!newEmail?.trim() || !confirmEmail?.trim()) {
        throw new Error("Both email fields are required");
    }

    const email = newEmail.trim().toLowerCase();
    const confirmedEmail = confirmEmail.trim().toLowerCase();

    if (email !== confirmedEmail) {
        throw new Error("Email addresses do not match");
    }

    const user = await User.findById(userId);

    if (!user) throw new Error("User not found");

    if (email === user.email.toLowerCase()) {
        throw new Error("New email must be different from your current email");
    }

    const existingUser = await User.findOne({
        email,
        _id: { $ne: user._id }
    });

    if (existingUser) {
        throw new Error("This email is already registered");
    }

    const otp = randomInt(100000, 1000000).toString();

    user.pendingEmail = email;
    user.emailChangeOtp = otp;
    user.emailChangeOtpExpiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await user.save();


    console.log("========== EMAIL CHANGE DEBUG ==========");
console.log("User ID:", userId);
console.log("New email:", email);
console.log("OTP generated:", Boolean(otp));
console.log("EMAIL_USER configured:", Boolean(process.env.EMAIL_USER));
console.log("EMAIL_PASS configured:", Boolean(process.env.EMAIL_PASS));

try {
    await sendOtpEmail(email, otp);
    console.log("OTP email sent successfully.");
} catch (error) {
    console.error("OTP EMAIL ERROR:", error);
    throw error;
}

console.log("========================================");

    return email;
};




export const resendUserEmailChangeOtp = async (userId) => {

    const user = await User.findById(userId);

    if (!user) {
        throw new Error("User not found.");
    }

    if (!user.pendingEmail) {
        throw new Error("No pending email change found. Please start again.");
    }

    const existingUser = await User.findOne({
        email: user.pendingEmail,
        _id: { $ne: user._id }
    });

    if (existingUser) {
        throw new Error("This email is already registered.");
    }

    const otp = randomInt(100000, 1000000).toString();

    user.emailChangeOtp = otp;
    user.emailChangeOtpExpiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await user.save();

    await sendOtpEmail(user.pendingEmail, otp);

    return user.pendingEmail;
};




export const verifyUserEmailChangeOtp = async (userId, otp) => {
    if (typeof otp !== "string" || !otp.trim()) {
        throw new Error("Please enter the OTP.");
    }

    const user = await User.findById(userId);

    if (!user) throw new Error("User not found.");

    if (
        !user.emailChangeOtp ||
        !user.emailChangeOtpExpiresAt ||
        !user.pendingEmail
    ) {
        throw new Error("OTP has expired. Please request a new OTP.");
    }

    if (user.emailChangeOtpExpiresAt.getTime() < Date.now()) {
        throw new Error("OTP has expired. Please request a new OTP.");
    }

    if (user.emailChangeOtp !== otp.trim()) {
        throw new Error("The OTP you entered is incorrect.");
    }

    const existingUser = await User.findOne({
        email: user.pendingEmail,
        _id: { $ne: user._id }
    });

    if (existingUser) {
        throw new Error("This email is already registered.");
    }

    user.email = user.pendingEmail;
    user.pendingEmail = null;
    user.emailChangeOtp = null;
    user.emailChangeOtpExpiresAt = null;

    await user.save();

    return true;
};





export const getUserForPasswordChange = async (userId) => {
    const user = await User.findById(userId);

    if (!user) throw new Error("User not found");

    if (user.googleId) {
        throw new Error("Google accounts cannot change their password here");
    }

    return user;
};



export const uploadUserProfileImage = async (userId, imageBuffer) => {
    if (!imageBuffer) {
        throw new Error("Please select an image");
    }

    const user = await User.findById(userId);

    if (!user) throw new Error("User not found");

    const uploadResult = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "zeitelle/profile-images",
                resource_type: "image"
            },
            (error, result) => {
                if (error) reject(error);
                else resolve(result);
            }
        );

        stream.end(imageBuffer);
    });

    user.profileImage = uploadResult.secure_url;

    await user.save();

    return user;
};