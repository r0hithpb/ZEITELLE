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