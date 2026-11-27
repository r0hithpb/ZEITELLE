import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import User from "../models/userModel.js";

console.log("GOOGLE CLIENT ID:", process.env.GOOGLE_CLIENT_ID);
console.log(
    "GOOGLE CLIENT SECRET:",
    process.env.GOOGLE_CLIENT_SECRET ? "FOUND" : "MISSING"
);
console.log("GOOGLE CALLBACK:", process.env.GOOGLE_CALLBACK_URL);


passport.use(
    new GoogleStrategy(
        {
            clientID: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            callbackURL: process.env.GOOGLE_CALLBACK_URL
        },

        async (accessToken, refreshToken, profile, done) => {
            try {

                console.log("Google Profile:", profile);

                const email = profile.emails?.[0]?.value;

                if (!email) {
                    return done(null, false);
                }

                const firstName = profile.name?.givenName || "";
                const lastName = profile.name?.familyName || "";
                const profileImage = profile.photos?.[0]?.value || "";

                // Find existing user using email
                let user = await User.findOne({
                    email: email.toLowerCase()
                });



                // Existing User


                if (user) {

                    // Existing Google account
                    if (user.googleId === profile.id) {

                        // Update Google profile image if needed
                        if (!user.profileImage && profileImage) {
                            user.profileImage = profileImage;
                        }

                        user.isVerified = true;

                        await user.save();

                        return done(null, user);
                    }


                    // Existing normal email/password account
                    if (!user.googleId) {

                        console.log(
                            "Existing email/password account found."
                        );



                        return done(null, user);
                    }


                    return done(null, user);
                }



                // Create new Google user


                user = await User.create({
                    firstName,
                    lastName,
                    email: email.toLowerCase(),
                    googleId: profile.id,
                    profileImage,
                    password: null,
                    isVerified: true
                });

                console.log(
                    "New Google user created:",
                    user.email
                );

                return done(null, user);

            } catch (error) {

                console.error(
                    "Google Authentication Error:",
                    error
                );

                return done(error, null);
            }
        }
    )
);



export default passport;