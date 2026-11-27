
export const messageMiddleware = (req, res, next) => {
    const messageCookie = req.cookies?.message;

    res.locals.successMessage = [];
    res.locals.errorMessage = [];

    if (messageCookie) {
        try {
            const message = JSON.parse(messageCookie);

            if (message.type === "success") {
                res.locals.successMessage = [message.message];
            } else if (message.type === "error") {
                res.locals.errorMessage = [message.message];
            }
        } catch (error) {
            console.error("Message cookie error:", error);
        }

        res.clearCookie("message", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/"
        });
    }

    next();
};
