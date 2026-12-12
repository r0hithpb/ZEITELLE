import mongoose from "mongoose";
import Coupon from "../../models/couponModel.js";
import { setMessage, getFlash } from "../../utils/message.js";

// ========================================
// HELPER FUNCTIONS
// ========================================

const normalizeCode = (value) =>
    String(value || "").trim().toUpperCase();

const redirectWithMessage = (res, type, message, path = "/admin/coupons") => {
    // The message travels in a one-time cookie, never in the URL
    setMessage(res, type, message);

    return res.redirect(path);
};

const getCouponFormData = (body = {}) => {
    const discountType = String(body.discountType || "").toUpperCase();

    const discountValue = Number(body.discountValue);
    const minOrderAmount = Number(body.minOrderAmount || 0);
    const maxDiscountAmount =
        body.maxDiscountAmount === "" ||
        body.maxDiscountAmount === undefined
            ? null
            : Number(body.maxDiscountAmount);

    const usageLimit =
        body.usageLimit === "" ||
        body.usageLimit === undefined
            ? null
            : Number(body.usageLimit);

    const perUserLimit = 1;

    const startsAt = new Date(body.startsAt);
    const expiresAt = new Date(body.expiresAt);

    return {
        code: normalizeCode(body.code),
        description: String(body.description || "").trim(),
        discountType,
        discountValue,
        minOrderAmount,
        maxDiscountAmount,
        usageLimit,
        perUserLimit,
        startsAt,
        expiresAt,
        isActive: body.isActive === "on" || body.isActive === "true"
    };
};

const validateCouponData = (data) => {
    if (!data.code) {
        return "Coupon code is required.";
    }

    if (!/^[A-Z0-9_-]+$/.test(data.code) || data.code.length > 30) {
        return "Coupon code can contain only letters, numbers, hyphens and underscores (maximum 30 characters).";
    }

    if (data.description.length > 300) {
        return "Description cannot exceed 300 characters.";
    }

    if (!["PERCENTAGE", "FIXED"].includes(data.discountType)) {
        return "Please select a valid discount type.";
    }

    if (
        !Number.isFinite(data.discountValue) ||
        data.discountValue <= 0
    ) {
        return "Discount value must be greater than zero.";
    }

    if (
        data.discountType === "PERCENTAGE" &&
        data.discountValue > 90
    ) {
        return "Percentage discount cannot exceed 90%.";
    }

    if (
        !Number.isFinite(data.minOrderAmount) ||
        data.minOrderAmount < 0
    ) {
        return "Minimum order amount cannot be negative.";
    }

    if (
        data.discountType === "FIXED" &&
        data.discountValue >= data.minOrderAmount
    ) {
        return "Discount amount must be lower than the minimum order amount.";
    }

    if (
        data.maxDiscountAmount !== null &&
        (
            !Number.isFinite(data.maxDiscountAmount) ||
            data.maxDiscountAmount < 0
        )
    ) {
        return "Maximum discount amount must be a valid non-negative number.";
    }

    if (
        data.usageLimit !== null &&
        (
            !Number.isSafeInteger(data.usageLimit) ||
            data.usageLimit < 1
        )
    ) {
        return "Usage limit must be a positive whole number.";
    }

    if (
        !Number.isSafeInteger(data.perUserLimit) ||
        data.perUserLimit < 1
    ) {
        return "Per-user limit must be at least 1.";
    }

    if (
        Number.isNaN(data.startsAt.getTime()) ||
        Number.isNaN(data.expiresAt.getTime())
    ) {
        return "Please provide valid coupon dates.";
    }

    if (data.expiresAt <= data.startsAt) {
        return "Expiry date must be later than the start date.";
    }

    return null;
};


// ========================================
// GET COUPON MANAGEMENT PAGE
// ========================================

export const getCoupons = async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const status = String(req.query.status || "all");

        const filter = {};

        if (search) {
            filter.code = {
                $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
                $options: "i"
            };
        }

        if (status === "active") {
            filter.isActive = true;
        } else if (status === "inactive") {
            filter.isActive = false;
        }

        const coupons = await Coupon.find(filter)
            .sort({ createdAt: -1 })
            .lean();

        const totalCoupons = await Coupon.countDocuments();

        const activeCoupons = await Coupon.countDocuments({
            isActive: true
        });

        const inactiveCoupons = totalCoupons - activeCoupons;

        return res.render("admin/coupons", {
            coupons,
            totalCoupons,
            activeCoupons,
            inactiveCoupons,
            search,
            status,
            message: getFlash(res).message,
            messageType: getFlash(res).messageType
        });

    } catch (error) {
        console.error("Get coupons error:", error);

        return res.status(500).send(
            "Unable to load coupons. Please try again."
        );
    }
};


// ========================================
// GET ADD COUPON PAGE
// ========================================

export const getAddCoupon = (req, res) => {
    return res.render("admin/addCoupon", {
        message: getFlash(res).message,
        messageType: getFlash(res).messageType
    });
};


// ========================================
// ADD NEW COUPON
// ========================================

export const addCoupon = async (req, res) => {
    try {
        const data = getCouponFormData(req.body);

        const validationError = validateCouponData(data);

        if (validationError) {
            return redirectWithMessage(
                res,
                "error",
                validationError,
                "/admin/coupons/add"
            );
        }

        const existingCoupon = await Coupon.findOne({
            code: data.code
        });

        if (existingCoupon) {
            return redirectWithMessage(
                res,
                "error",
                "This coupon code already exists.",
                "/admin/coupons/add"
            );
        }

        await Coupon.create(data);

        return redirectWithMessage(
            res,
            "success",
            "Coupon created successfully."
        );

    } catch (error) {
        console.error("Add coupon error:", error);

        const message = error.code === 11000
            ? "This coupon code already exists."
            : "Unable to create coupon.";

        return redirectWithMessage(res, "error", message);
    }
};


// ========================================
// GET EDIT COUPON PAGE
// ========================================

export const getEditCoupon = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid coupon."
            );
        }

        const coupon = await Coupon.findById(req.params.id).lean();

        if (!coupon) {
            return redirectWithMessage(
                res,
                "error",
                "Coupon not found."
            );
        }

        return res.render("admin/editCoupon", {
            coupon,
            message: getFlash(res).message,
            messageType: getFlash(res).messageType
        });

    } catch (error) {
        console.error("Get edit coupon error:", error);

        return redirectWithMessage(
            res,
            "error",
            "Unable to load coupon."
        );
    }
};


// ========================================
// UPDATE COUPON
// ========================================

export const editCoupon = async (req, res) => {
    const editPath = `/admin/coupons/edit/${req.params.id}`;

    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid coupon."
            );
        }

        const coupon = await Coupon.findById(req.params.id);

        if (!coupon) {
            return redirectWithMessage(
                res,
                "error",
                "Coupon not found."
            );
        }

        const data = getCouponFormData(req.body);

        const validationError = validateCouponData(data);

        if (validationError) {
            return redirectWithMessage(
                res,
                "error",
                validationError,
                editPath
            );
        }

        const duplicate = await Coupon.findOne({
            code: data.code,
            _id: { $ne: coupon._id }
        });

        if (duplicate) {
            return redirectWithMessage(
                res,
                "error",
                "Another coupon already uses this code.",
                editPath
            );
        }

        // Do not reduce the total usage limit below existing usage.
        if (
            data.usageLimit !== null &&
            data.usageLimit < coupon.usedCount
        ) {
            return redirectWithMessage(
                res,
                "error",
                "Usage limit cannot be lower than the number of times this coupon has already been used.",
                editPath
            );
        }

        // Do not reduce the per-user limit below an existing user's usage.
        const highestUserUsage = Math.max(
            0,
            ...coupon.usedBy.map(user => user.usageCount)
        );

        if (data.perUserLimit < highestUserUsage) {
            return redirectWithMessage(
                res,
                "error",
                "Per-user limit cannot be lower than an existing customer's usage.",
                editPath
            );
        }

        Object.assign(coupon, data);

        await coupon.save();

        return redirectWithMessage(
            res,
            "success",
            "Coupon updated successfully."
        );

    } catch (error) {
        console.error("Edit coupon error:", error);

        const message = error.code === 11000
            ? "Another coupon already uses this code."
            : "Unable to update coupon.";

        return redirectWithMessage(
            res,
            "error",
            message,
            editPath
        );
    }
};


// ========================================
// TOGGLE COUPON STATUS
// ========================================

export const toggleCouponStatus = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid coupon."
            );
        }

        const coupon = await Coupon.findById(req.params.id);

        if (!coupon) {
            return redirectWithMessage(
                res,
                "error",
                "Coupon not found."
            );
        }

        coupon.isActive = !coupon.isActive;

        await coupon.save();

        const message = coupon.isActive
            ? "Coupon activated successfully."
            : "Coupon deactivated successfully.";

        return redirectWithMessage(res, "success", message);

    } catch (error) {
        console.error("Toggle coupon status error:", error);

        return redirectWithMessage(
            res,
            "error",
            "Unable to change coupon status."
        );
    }
};


// ========================================
// DELETE COUPON
// ========================================

export const deleteCoupon = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return redirectWithMessage(
                res,
                "error",
                "Invalid coupon."
            );
        }

        const coupon = await Coupon.findById(req.params.id);

        if (!coupon) {
            return redirectWithMessage(
                res,
                "error",
                "Coupon not found."
            );
        }

        // Preserve coupon records that have already been used.
        if (coupon.usedCount > 0) {
            return redirectWithMessage(
                res,
                "error",
                "This coupon has already been used. Deactivate it instead of deleting it."
            );
        }

        await Coupon.findByIdAndDelete(coupon._id);

        return redirectWithMessage(
            res,
            "success",
            "Coupon deleted successfully."
        );

    } catch (error) {
        console.error("Delete coupon error:", error);

        return redirectWithMessage(
            res,
            "error",
            "Unable to delete coupon."
        );
    }
};