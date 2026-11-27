

import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,

    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});


export const sendOtpEmail = async (email, otp) => {
    try {
        const info = await transporter.sendMail({
            from: `"ZEITELLE" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: "Zeitelle OTP",
            text: `Your Zeitelle OTP is ${otp}`
        });

        console.log("Email delivery response:", info);
        console.log("Message ID:", info.messageId);
        console.log("Accepted:", info.accepted);
        console.log("Rejected:", info.rejected);

        return info;

    } catch (error) {
        console.error("Email sending failed:", error);
        throw error;
    }
};
