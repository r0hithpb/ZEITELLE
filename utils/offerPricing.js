export const roundMoney = (value) => {
    return Math.round(
        (Number(value) + Number.EPSILON) * 100
    ) / 100;
};

/**
 * Calculates the offer price for one product.
 * The offer discount is applied to the current product selling price.
 */
export const calculateItemOfferPrice = (
    basePrice,
    quantity = 1,
    offer = null
) => {
    const unitPrice = Math.max(0, Number(basePrice) || 0);
    const qty = Math.max(1, Number(quantity) || 1);

    const originalUnitPrice = roundMoney(unitPrice);

    if (!offer || unitPrice <= 0) {
        return {
            originalUnitPrice,
            finalUnitPrice: originalUnitPrice,
            discountPerUnit: 0,
            lineSubtotal: roundMoney(unitPrice * qty),
            lineDiscount: 0,
            lineTotal: roundMoney(unitPrice * qty),
            appliedOffer: null
        };
    }

    const percentage = Number(offer.discountPercentage) || 0;

    const discountPerUnit = roundMoney(
        unitPrice * percentage / 100
    );

    const finalUnitPrice = roundMoney(
        Math.max(0, unitPrice - discountPerUnit)
    );

    const lineSubtotal = roundMoney(unitPrice * qty);
    const lineDiscount = roundMoney(discountPerUnit * qty);
    const lineTotal = roundMoney(finalUnitPrice * qty);

    return {
        originalUnitPrice,
        finalUnitPrice,
        discountPerUnit,
        lineSubtotal,
        lineDiscount,
        lineTotal,
        appliedOffer: {
            _id: offer._id,
            offerName: offer.offerName,
            discountPercentage: percentage,
            offerType: offer.offerType || "product"
        }
    };
};