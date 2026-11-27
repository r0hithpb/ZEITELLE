
document.addEventListener("DOMContentLoaded", () => {
    const notifications = document.querySelectorAll(
        ".checkout-alert, .success-alert, .error-alert, .success-message, .error-message"
    );

    notifications.forEach((notification) => {
        setTimeout(() => {
            notification.style.transition =
                "opacity 0.5s ease, transform 0.5s ease";

            notification.style.opacity = "0";
            notification.style.transform = "translateY(-10px)";

            setTimeout(() => {
                notification.remove();
            }, 500);
        }, 3000);
    });
})




