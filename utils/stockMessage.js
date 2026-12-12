// Stock error messages that say exactly WHICH variant (case diameter) is short.
export const variantLabel = (productName, diameter) => {

    const name = String(productName || "").trim();

    return name
        ? `${name} (${diameter} mm)`
        : `the ${diameter} mm variant`;
};


// Units that can actually be bought: limited by BOTH product total and variant stock
export const availableUnits = (product, variant) => {

    return Math.min(
        Number(product?.stock) || 0,
        Number(variant?.stock) || 0
    );
};


// available: units left for that variant. Leave it out when unknown.
export const stockMessage = ({ productName, diameter, available }) => {

    const label = variantLabel(productName, diameter);

    if (available === undefined || available === null) {
        return `Insufficient stock for ${label}.`;
    }

    const units = Number(available) || 0;

    if (units <= 0) {
        return `${label} is out of stock.`;
    }

    return `Only ${units} unit(s) of ${label} available.`;
};