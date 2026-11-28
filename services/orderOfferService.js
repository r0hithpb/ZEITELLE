import { getBestOffersForProducts } from "./offerService.js";
import { calculateItemOfferPrice } from "../utils/offerPricing.js";


export const applyOffersToOrderItems = async (items) => {
    if (!Array.isArray(items) || items.length === 0) {
        return [];
    }

    // Best offer per product: the larger of the product offer and category offer
    const offerMap = await getBestOffersForProducts(
        items
            .filter(item => item.product?._id)
            .map(item => item.product)
    );

    return items.map(item => {
        const plainItem = typeof item.toObject === "function"
            ? item.toObject()
            : { ...item };

        const product = item.product;
        const productId = product?._id?.toString();

        const offer = productId
            ? offerMap.get(productId) || null
            : null;

        const offerPricing = calculateItemOfferPrice(
            product?.price,
            item.quantity,
            offer
        );

        return {
            ...plainItem,
            offerPricing
        };
    });
};


export const applyOfferToSingleItem = async (product, quantity) => {
    const offerMap = await getBestOffersForProducts([product]);

    const offer = offerMap.get(String(product._id)) || null;

    const offerPricing = calculateItemOfferPrice(
        product.price,
        quantity,
        offer
    );

    return {
        product,
        quantity: offerPricing.quantity,
        offerPricing
    };
};


export const buildOrderItemPriceFields = (offerPricing) => ({
    // Final price after the offer (what the customer is charged)
    price: offerPricing.finalUnitPrice,

    // Price before the offer
    priceBeforeOffer: offerPricing.originalUnitPrice,

    // Offer snapshot
    offerName: offerPricing.appliedOffer?.offerName || "",
    offerDiscountPercentage:
        offerPricing.appliedOffer?.discountPercentage || 0,
    offerDiscountPerUnit: offerPricing.discountPerUnit
});