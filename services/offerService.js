import mongoose from "mongoose";
import Offer from "../models/offerModel.js";
import Product from "../models/productModel.js";
import Category from "../models/categoryModel.js";

const validateOfferDates = (startDate, endDate) => {
    const start = new Date(startDate);
    const end = new Date(endDate);

    if (
        !startDate ||
        !endDate ||
        Number.isNaN(start.getTime()) ||
        Number.isNaN(end.getTime())
    ) {
        throw new Error("Please provide valid offer dates.");
    }

    if (end <= start) {
        throw new Error("Offer end date must be after start date.");
    }

    return { start, end };
};

const validateDiscount = (discountPercentage) => {
    const discount = Number(discountPercentage);

    if (
        !Number.isFinite(discount) ||
        discount < 1 ||
        discount > 90
    ) {
        throw new Error("Discount must be between 1% and 90%.");
    }

    return discount;
};

const validateProduct = async (productId) => {
    if (!mongoose.Types.ObjectId.isValid(productId)) {
        throw new Error("Invalid product selected.");
    }

    const product = await Product.findOne({
        _id: productId,
        isDeleted: false
    });

    if (!product) {
        throw new Error("Selected product does not exist or is unavailable.");
    }

    return product;
};

const validateCategory = async (categoryId) => {
    if (!categoryId || !mongoose.Types.ObjectId.isValid(categoryId)) {
        throw new Error("Please select a valid category.");
    }

    const category = await Category.findOne({
        _id: categoryId,
        isActive: true
    });

    if (!category) {
        throw new Error("Selected category does not exist or is unavailable.");
    }

    return category;
};

const validateOfferType = (offerType) => {
    if (offerType !== "product" && offerType !== "category") {
        throw new Error("Please select a valid offer type.");
    }

    return offerType;
};

// One active offer per product, and one active offer per category,
// for any given period. A product offer and a category offer may overlap:
// the larger of the two is applied when the price is calculated.
const checkOverlappingOffer = async ({
    offerType,
    product,
    category,
    startDate,
    endDate,
    excludeOfferId = null
}) => {
    const query = {
        isActive: true,
        startDate: { $lt: endDate },
        endDate: { $gt: startDate }
    };

    if (offerType === "category") {
        query.offerType = "category";
        query.category = category;
    } else {
        query.product = product;
    }

    if (excludeOfferId) {
        query._id = { $ne: excludeOfferId };
    }

    const overlappingOffer = await Offer.findOne(query);

    if (overlappingOffer) {
        throw new Error(
            offerType === "category"
                ? "This category already has an active offer during the selected period."
                : "This product already has an active offer during the selected period."
        );
    }
};

const validateOfferName = (offerName) => {
    if (
        typeof offerName !== "string" ||
        !offerName.trim() ||
        offerName.trim().length > 100
    ) {
        throw new Error("Please enter a valid offer name (maximum 100 characters).");
    }
};

// Validates the target (product or category) and returns the fields to store
const resolveTarget = async ({ offerType, product, category }) => {
    if (offerType === "category") {
        await validateCategory(category);
        return { product: undefined, category };
    }

    await validateProduct(product);
    return { product, category: undefined };
};

export const createOffer = async (offerData) => {
    const {
        offerName,
        product,
        category,
        discountPercentage,
        startDate,
        endDate,
        isActive = true
    } = offerData;

    const offerType = validateOfferType(offerData.offerType || "product");

    validateOfferName(offerName);

    if (typeof isActive !== "boolean") {
        throw new Error("Invalid offer status.");
    }

    const target = await resolveTarget({ offerType, product, category });

    const discount = validateDiscount(discountPercentage);
    const dates = validateOfferDates(startDate, endDate);

    if (isActive) {
        await checkOverlappingOffer({
            offerType,
            ...target,
            startDate: dates.start,
            endDate: dates.end
        });
    }

    const offer = await Offer.create({
        offerName: offerName.trim(),
        offerType,
        ...target,
        discountPercentage: discount,
        startDate: dates.start,
        endDate: dates.end,
        isActive
    });

    return offer;
};

export const updateOffer = async (offerId, offerData) => {
    if (!mongoose.Types.ObjectId.isValid(offerId)) {
        throw new Error("Invalid offer ID.");
    }

    const offer = await Offer.findById(offerId);

    if (!offer) {
        throw new Error("Offer not found.");
    }

    const pick = (key, current) =>
        offerData[key] !== undefined ? offerData[key] : current;

    const offerName = pick("offerName", offer.offerName);
    const offerType = validateOfferType(
        pick("offerType", offer.offerType || "product")
    );
    const product = pick("product", offer.product);
    const category = pick("category", offer.category);
    const discountPercentage = pick("discountPercentage", offer.discountPercentage);
    const startDate = pick("startDate", offer.startDate);
    const endDate = pick("endDate", offer.endDate);
    const isActive = pick("isActive", offer.isActive);

    validateOfferName(offerName);

    if (typeof isActive !== "boolean") {
        throw new Error("Invalid offer status.");
    }

    const target = await resolveTarget({ offerType, product, category });

    const discount = validateDiscount(discountPercentage);
    const dates = validateOfferDates(startDate, endDate);

    if (isActive) {
        await checkOverlappingOffer({
            offerType,
            ...target,
            startDate: dates.start,
            endDate: dates.end,
            excludeOfferId: offer._id
        });
    }

    offer.offerName = offerName.trim();
    offer.offerType = offerType;
    offer.product = target.product;
    offer.category = target.category;
    offer.discountPercentage = discount;
    offer.startDate = dates.start;
    offer.endDate = dates.end;
    offer.isActive = isActive;

    await offer.save();

    return offer;
};

export const toggleOfferStatus = async (offerId, isActive) => {
    if (!mongoose.Types.ObjectId.isValid(offerId)) {
        throw new Error("Invalid offer ID.");
    }

    if (typeof isActive !== "boolean") {
        throw new Error("Invalid offer status.");
    }

    const offer = await Offer.findById(offerId);

    if (!offer) {
        throw new Error("Offer not found.");
    }

    if (isActive) {
        const offerType = offer.offerType || "product";

        await resolveTarget({
            offerType,
            product: offer.product,
            category: offer.category
        });

        await checkOverlappingOffer({
            offerType,
            product: offer.product,
            category: offer.category,
            startDate: offer.startDate,
            endDate: offer.endDate,
            excludeOfferId: offer._id
        });
    }

    offer.isActive = isActive;
    await offer.save();

    return offer;
};

export const deleteOffer = async (offerId) => {
    if (!mongoose.Types.ObjectId.isValid(offerId)) {
        throw new Error("Invalid offer ID.");
    }

    const offer = await Offer.findByIdAndDelete(offerId);

    if (!offer) {
        throw new Error("Offer not found.");
    }

    return offer;
};

export const getAllOffers = async () => {
    return Offer.find()
        .populate("product", "productName price orginalPrice isDeleted")
        .populate("category", "name isActive")
        .sort({ createdAt: -1 })
        .lean();
};

export const getOfferById = async (offerId) => {
    if (!mongoose.Types.ObjectId.isValid(offerId)) {
        throw new Error("Invalid offer ID.");
    }

    const offer = await Offer.findById(offerId)
        .populate("product", "productName price orginalPrice isDeleted")
        .populate("category", "name isActive")
        .lean();

    if (!offer) {
        throw new Error("Offer not found.");
    }

    return offer;
};



// Get currently active offers for selected products
export const getActiveOffersForProducts = async (
    productIds,
    now = new Date()
) => {
    if (!Array.isArray(productIds) || productIds.length === 0) {
        return [];
    }

    return Offer.find({
        product: { $in: productIds },
        isActive: true,
        startDate: { $lte: now },
        endDate: { $gte: now }
    })
    .select(
        "offerName product discountPercentage startDate endDate"
    )
    .lean();
};


const normalizeCategoryName = (name) =>
    String(name || "").trim().toLowerCase();

const pickLargerOffer = (first, second) => {
    if (!first) return second || null;
    if (!second) return first;

    // On a tie the first offer (the product offer) wins
    return Number(second.discountPercentage) > Number(first.discountPercentage)
        ? second
        : first;
};

/**
 * Finds the best (largest) active offer for each product.
 * A product can have a product offer and a category offer at the same time;
 * the one with the larger discount percentage is used.
 *
 * products: array of product objects with _id and category (category name)
 * Returns:  Map of productId (string) -> offer object
 */
export const getBestOffersForProducts = async (
    products,
    now = new Date()
) => {
    const bestOffers = new Map();

    if (!Array.isArray(products) || products.length === 0) {
        return bestOffers;
    }

    const validProducts = products.filter(product => product?._id);

    const [productOffers, categoryOffers] = await Promise.all([
        getActiveOffersForProducts(
            validProducts.map(product => product._id),
            now
        ),

        Offer.find({
            offerType: "category",
            isActive: true,
            startDate: { $lte: now },
            endDate: { $gte: now }
        })
            .populate({
                path: "category",
                select: "name isActive"
            })
            .select("offerName offerType category discountPercentage startDate endDate")
            .lean()
    ]);

    const productOfferMap = new Map(
        productOffers.map(offer => [
            offer.product.toString(),
            { ...offer, offerType: "product" }
        ])
    );

    // Best active category offer for each category name
    const categoryOfferMap = new Map();

    categoryOffers.forEach(offer => {
        if (!offer.category || offer.category.isActive === false) {
            return;
        }

        const key = normalizeCategoryName(offer.category.name);

        categoryOfferMap.set(
            key,
            pickLargerOffer(categoryOfferMap.get(key), offer)
        );
    });

    validProducts.forEach(product => {
        const productOffer = productOfferMap.get(product._id.toString()) || null;

        const categoryOffer =
            categoryOfferMap.get(normalizeCategoryName(product.category)) || null;

        const best = pickLargerOffer(productOffer, categoryOffer);

        if (best) {
            bestOffers.set(product._id.toString(), best);
        }
    });

    return bestOffers;
};