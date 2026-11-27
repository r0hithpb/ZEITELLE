
// Only unpaid online orders are matched. A COD order, or a paid order that an
// admin later moves to "Pending", is still a real order and stays visible.
const unconfirmedOnlineOrder = {
    paymentMethod: "RAZORPAY",
    orderStatus: "PENDING",
    paymentStatus: { $in: ["PENDING", "FAILED"] }
};

// Spread this into an Order.find / countDocuments filter:
//   Order.find({ user: id, ...confirmedOrdersFilter })
export const confirmedOrdersFilter = {
    $nor: [unconfirmedOnlineOrder]
};