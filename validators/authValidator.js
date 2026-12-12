import { body, validationResult } from "express-validator";
import { setMessage } from "../utils/message.js";

// Same rules as the signup form (views/user/signup.ejs), enforced on the server
const NAME_PATTERN = /^[A-Za-z]+(?: [A-Za-z]+)*$/;
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;

export const signupValidator = [

    body("firstName")
        .isString().withMessage("Please enter your first name.")
        .bail()
        .trim()
        .notEmpty().withMessage("Please enter your first name.")
        .bail()
        .isLength({ max: 50 }).withMessage("First name must be 50 characters or fewer.")
        .bail()
        .matches(NAME_PATTERN).withMessage("First name can contain only letters and spaces."),

    body("lastName")
        .isString().withMessage("Please enter your last name.")
        .bail()
        .trim()
        .notEmpty().withMessage("Please enter your last name.")
        .bail()
        .isLength({ max: 50 }).withMessage("Last name must be 50 characters or fewer.")
        .bail()
        .matches(NAME_PATTERN).withMessage("Last name can contain only letters and spaces."),

    body("email")
        .isString().withMessage("Please enter your email address.")
        .bail()
        .trim()
        .notEmpty().withMessage("Please enter your email address.")
        .bail()
        .isLength({ max: 254 }).withMessage("Email address is too long.")
        .bail()
        .isEmail().withMessage("Please enter a valid email address.")
        .bail()
        .toLowerCase(),

    body("password")
        .isString().withMessage("Please enter a password.")
        .bail()
        .notEmpty().withMessage("Please enter a password.")
        .bail()
        .isLength({ min: 8 }).withMessage("Password must contain at least 8 characters.")
        .bail()
        // bcrypt ignores everything after 72 bytes, so keep well inside that
        .isLength({ max: 64 }).withMessage("Password must be 64 characters or fewer.")
        .bail()
        .matches(PASSWORD_PATTERN).withMessage("Password must include letters, numbers and a special character."),

    body("confirmPassword")
        .isString().withMessage("Please confirm your password.")
        .bail()
        .notEmpty().withMessage("Please confirm your password.")
        .bail()
        .custom((value, { req }) => value === req.body.password)
        .withMessage("Passwords do not match."),

    // Checkbox: browsers send "on" only when it is ticked
    body("terms")
        .custom((value) => value === "on" || value === "true" || value === true)
        .withMessage("Please agree to the Terms of Use and Privacy Policy."),

    // Optional
    body("referralCode")
        .optional({ values: "falsy" })
        .isString().withMessage("Invalid referral code.")
        .bail()
        .trim()
        .toUpperCase()
        .matches(/^[A-Z0-9]{1,20}$/).withMessage("Invalid referral code.")

];


// Stops the request on the first validation error and sends the user back to the form
export const handleSignupValidation = (req, res, next) => {

    const errors = validationResult(req);

    if (errors.isEmpty()) {
        return next();
    }

    setMessage(res, "error", errors.array({ onlyFirstError: true })[0].msg);

    return res.redirect("/signup");
};