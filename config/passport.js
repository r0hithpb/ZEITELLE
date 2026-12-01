import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";

import User from "../models/userModel.js";
import Referral from "../models/referralModel.js";

import {
    ensureReferralCredentials,
    processSignupReferralReward
} from "../services/referralService.js";


passport.use(
    new GoogleStrategy(
        {
            clientID: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            callbackURL: process.env.GOOGLE_CALLBACK_URL,

            // Allow access to the Express request
            passReqToCallback: true
        },

        async (req, accessToken, refreshToken, profile, done) => {
            try {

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

                // Existing user
                if (user) {


                    // Prevent blocked users from logging in
                    if (user.isBlocked) {
                        return done(null, false);
                    }

                    // Existing Google account
                    if (user.googleId === profile.id) {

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

                // Generate referral credentials for the new user
                await ensureReferralCredentials(user);

                // Check whether the new Google user arrived through a referral link
                const referralToken = req.cookies?.referralToken;

                if (referralToken) {
                    try {
                        const referrer = await User.findOne({
                            referralToken,
                            isVerified: true,
                            isBlocked: false
                        });

                        if (
                            referrer &&
                            referrer._id.toString() !== user._id.toString()
                        ) {
                            const existingReferral = await Referral.findOne({
                                referredUser: user._id
                            });

                            if (!existingReferral) {
                                await Referral.create({
                                    referrer: referrer._id,
                                    referredUser: user._id,
                                    referralCode: referrer.referralCode,
                                    referralMethod: "LINK",
                                    status: "PENDING"
                                });
                            }

                            // Pay the signup rewards: credits both wallets right away
                            await processSignupReferralReward(user._id);
                        }
                    } catch (referralError) {
                        console.error(
                            "Google signup referral attribution error:",
                            referralError
                        );
                    }
                }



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