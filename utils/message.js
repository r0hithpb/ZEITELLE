export const setMessage = (res, type, message) => {

    res.cookie("message", JSON.stringify({

        type,

        message

    }), {

        httpOnly: true,

        secure: false,

        sameSite: "lax",

        maxAge: 5000,

        path: "/"

    })

}


// Read the one-time message for THIS request.
export const getFlash = (res) => {

    const error = res.locals.errorMessage?.[0] || ""
    const success = res.locals.successMessage?.[0] || ""

    return {
        error,
        success,
        message: error || success,
        messageType: error ? "error" : "success"
    }

}


// Keep submitted form values for ONE redirect (e.g. to refill a form after an error)
const FORM_COOKIE = "flashForm"

export const setFormData = (res, data = {}) => {

    res.cookie(FORM_COOKIE, JSON.stringify(data), {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        maxAge: 5000,
        path: "/"
    })

}

export const takeFormData = (req, res) => {

    const raw = req.cookies?.[FORM_COOKIE]

    if (!raw) {
        return {}
    }

    res.clearCookie(FORM_COOKIE, {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/"
    })

    try {
        const data = JSON.parse(raw)
        return data && typeof data === "object" ? data : {}
    } catch (error) {
        return {}
    }

}