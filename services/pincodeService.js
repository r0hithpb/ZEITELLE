const API_URL = "https://api.postalpincode.in/pincode";
const REQUEST_TIMEOUT_MS = 8000;

const VALID_CACHE_MS = 24 * 60 * 60 * 1000;   // 24 hours
const INVALID_CACHE_MS = 10 * 60 * 1000;      // 10 minutes

// Same list (and spelling) as the State dropdown in addressForm.ejs
export const INDIAN_STATES = [
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh",
    "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka",
    "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
    "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim",
    "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
    "West Bengal", "Andaman and Nicobar Islands", "Chandigarh",
    "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir",
    "Ladakh", "Lakshadweep", "Puducherry"
];

// "Jammu & Kashmir" -> "jammuandkashmir"
const normalizeState = (value) =>
    String(value || "")
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/\bnct of\b/g, "")
        .replace(/[^a-z]/g, "");

const STATE_LOOKUP = new Map(
    INDIAN_STATES.map(state => [normalizeState(state), state])
);

// Older / alternate names used by India Post
const STATE_ALIASES = {
    orissa: "Odisha",
    uttaranchal: "Uttarakhand",
    pondicherry: "Puducherry",
    dadraandnagarhaveli: "Dadra and Nagar Haveli and Daman and Diu",
    damananddiu: "Dadra and Nagar Haveli and Daman and Diu",
    dadraandnagarhavelianddamananddiu: "Dadra and Nagar Haveli and Daman and Diu"
};

// Convert any state spelling to the exact name used in our dropdown.
// Returns null when the state is not recognised.
export const canonicalState = (value) => {
    const key = normalizeState(value);

    return STATE_LOOKUP.get(key) || STATE_ALIASES[key] || null;
};


export class PincodeServiceError extends Error {
    constructor(message) {
        super(message);
        this.name = "PincodeServiceError";
    }
}


const cache = new Map();

/**
 * Looks up a PIN code.
 *
 * Returns:
 *   { valid: false }                                  -> PIN does not exist
 *   { valid: true, pincode, state, district, areas }  -> PIN exists
 *
 * Throws PincodeServiceError when India Post cannot be reached,
 * so callers can tell "invalid PIN" apart from "service down".
 */
export const lookupPincode = async (pincode) => {
    const pin = String(pincode || "").trim();

    const cached = cache.get(pin);

    if (cached && cached.expiresAt > Date.now()) {
        return cached.result;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let json;

    try {
        const response = await fetch(`${API_URL}/${encodeURIComponent(pin)}`, {
            signal: controller.signal,
            headers: { Accept: "application/json" }
        });

        if (!response.ok) {
            throw new Error(`PIN API responded with status ${response.status}`);
        }

        json = await response.json();

    } catch (error) {
        console.error("PIN code lookup failed:", error.message);

        throw new PincodeServiceError(
            "Unable to verify the PIN code right now. Please try again in a moment."
        );

    } finally {
        clearTimeout(timer);
    }

    const entry = Array.isArray(json) ? json[0] : null;

    if (!entry) {
        throw new PincodeServiceError(
            "Unable to verify the PIN code right now. Please try again in a moment."
        );
    }

    const offices = Array.isArray(entry.PostOffice) ? entry.PostOffice : [];

    // India Post answers Status "Error" / "404" with no post offices
    // when the PIN code does not exist.
    if (entry.Status !== "Success" || offices.length === 0) {
        const result = { valid: false };

        cache.set(pin, {
            result,
            expiresAt: Date.now() + INVALID_CACHE_MS
        });

        return result;
    }

    const first = offices[0];

    const result = {
        valid: true,
        pincode: pin,
        state: canonicalState(first.State),
        stateRaw: first.State || "",
        district: first.District || "",
        areas: [...new Set(offices.map(office => office.Name).filter(Boolean))]
    };

    cache.set(pin, {
        result,
        expiresAt: Date.now() + VALID_CACHE_MS
    });

    return result;
};