
export const normalizeIndianMobile = (value) => {

    if (typeof value !== "string") {
        return null;
    }

    const raw = value.trim();

    // Only digits, spaces, - . ( ) and an optional leading +
    if (!/^\+?[\d\s\-().]+$/.test(raw)) {
        return null;
    }

    const hasPlus = raw.startsWith("+");
    const digits = raw.replace(/\D/g, "");

    let national;

    if (digits.length === 10 && !hasPlus) {
        national = digits;
    } else if (digits.length === 11 && digits.startsWith("0") && !hasPlus) {
        national = digits.slice(1);
    } else if (digits.length === 12 && digits.startsWith("91")) {
        national = digits.slice(2);
    } else if (digits.length === 14 && digits.startsWith("0091") && !hasPlus) {
        national = digits.slice(4);
    } else {
        return null;
    }

    // Mobile numbers start with 6, 7, 8 or 9
    if (!/^[6-9]\d{9}$/.test(national)) {
        return null;
    }

    // Reject obvious fake numbers such as 9999999999
    if (/^(\d)\1{9}$/.test(national)) {
        return null;
    }

    return national;
};