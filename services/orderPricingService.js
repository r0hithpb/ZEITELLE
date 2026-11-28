const FREE_SHIPPING_THRESHOLD = 10000;
const TAX_RATE = 18;
const DELIVERY_CHARGE = 100;

const round2 = (value) =>
    Math.round((Number(value) + Number.EPSILON) * 100) / 100;

/**
 * Unit price the customer is actually charged.
 *
 * If the item went through applyOffersToOrderItems() /
 * applyOfferToSingleItem() it carries `offerPricing`, and the offer price
 * (larger of product / category offer) is used. Otherwise the plain
 * product price is used.
 */
const getChargedUnitPrice = (item) => {
    const offerUnitPrice = Number(item?.offerPricing?.finalUnitPrice);

    if (Number.isFinite(offerUnitPrice) && offerUnitPrice >= 0) {
        return offerUnitPrice;
    }

    return Number(item.product.price) || 0;
};

export const calculateOrderPricing = (
    items,
    couponDiscount = 0
) => {
    // Subtotal = what the customer pays for the products (after offers)
    const subtotal = round2(
        items.reduce((total, item) => {
            const quantity = Number(item.quantity) || 0;

            return total + getChargedUnitPrice(item) * quantity;
        }, 0)
    );

    // Original (MRP) total, before any selling-price cut or offer
    const originalTotal = round2(
        items.reduce((total, item) => {
            const listedPrice = Number(item.product.price) || 0;

            const originalPrice =
                Number(item.product.orginalPrice) > listedPrice
                    ? Number(item.product.orginalPrice)
                    : listedPrice;

            return total + originalPrice * (Number(item.quantity) || 0);
        }, 0)
    );

    const discount = round2(Math.max(originalTotal - subtotal, 0));

    // Tax is already included in the product price.
    const taxAmount = subtotal > 0
        ? Math.round(subtotal * TAX_RATE / (100 + TAX_RATE))
        : 0;

    // Validate coupon discount.
    const validCouponDiscount = Math.min(
        Math.max(Number(couponDiscount) || 0, 0),
        subtotal
    );

    // Free shipping is decided on the subtotal after offers.
    const shippingCharge =
        subtotal > 0 && subtotal < FREE_SHIPPING_THRESHOLD
            ? DELIVERY_CHARGE
            : 0;

    // Coupon discount is deducted from the payable amount.
    // Tax is informational and is not added again.
    const totalAmount = round2(
        subtotal - validCouponDiscount + shippingCharge
    );

    return {
        originalTotal,
        subtotal,
        discount,
        couponDiscount: validCouponDiscount,
        taxRate: TAX_RATE,
        taxAmount,
        shippingCharge,
        freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
        totalAmount
    };
};