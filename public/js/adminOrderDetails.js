document.addEventListener("DOMContentLoaded", () => {

    const modal = document.getElementById("returnConfirmModal");
    const modalTitle = document.getElementById("returnModalTitle");
    const modalMessage = document.getElementById("returnModalMessage");
    const modalIcon = document.getElementById("returnModalIcon");

    const cancelButton = document.getElementById("cancelReturnAction");
    const confirmButton = document.getElementById("confirmReturnAction");

    const rejectionWrap = document.getElementById("returnRejectionWrap");
    const rejectionInput = document.getElementById("returnRejectionReason");
    const rejectionError = document.getElementById("returnRejectionError");

    const forms = document.querySelectorAll(".return-confirm-form");

    if (!modal || !cancelButton || !confirmButton) return;

    let selectedForm = null;

    // Open custom confirmation modal.
    forms.forEach(form => {

        form.addEventListener("submit", (event) => {

            event.preventDefault();

            selectedForm = form;

            const decision = form.querySelector(
                'input[name="decision"]'
            )?.value;

            modalTitle.textContent =
                form.dataset.title || "Confirm Return Action";

            modalMessage.textContent =
                form.dataset.message || "Are you sure you want to continue?";

            confirmButton.textContent =
                form.dataset.action || "CONFIRM";

            if (decision === "APPROVED") {

                modalIcon.textContent = "✓";
                modalIcon.className =
                    "return-modal-icon approve-icon";

                confirmButton.className =
                    "return-modal-confirm approve-confirm";

            } else {

                modalIcon.textContent = "×";
                modalIcon.className =
                    "return-modal-icon reject-icon";

                confirmButton.className =
                    "return-modal-confirm reject-confirm";
            }

            // A rejection needs a reason that the customer will see
            if (rejectionWrap && rejectionInput && rejectionError) {
                rejectionInput.value = "";
                rejectionError.style.display = "none";
                rejectionWrap.style.display =
                    decision === "REJECTED" ? "block" : "none";
            }

            modal.classList.add("active");
            document.body.classList.add("modal-open");

        });

    });


    // Cancel button.
    cancelButton.addEventListener("click", closeModal);


    // Confirm button.
    confirmButton.addEventListener("click", () => {

        if (!selectedForm) {
            console.log("No return form selected!");
            return;
        }

        const formToSubmit = selectedForm;

        // Rejections must include a reason
        const isRejection =
            formToSubmit.querySelector('input[name="decision"]')?.value === "REJECTED";

        if (isRejection) {
            const reason = (rejectionInput?.value || "").trim();

            if (!reason) {
                rejectionError.style.display = "block";
                rejectionInput.focus();
                return;
            }

            const hiddenReason = formToSubmit.querySelector('input[name="rejectionReason"]');
            if (hiddenReason) hiddenReason.value = reason;
        }

        console.log(
            "Submitting return decision:",
            formToSubmit.querySelector('input[name="decision"]').value
        );

        console.log("Form URL:", formToSubmit.action);

        confirmButton.disabled = true;
        confirmButton.textContent = "PROCESSING...";

        HTMLFormElement.prototype.submit.call(formToSubmit);

    });


    // Close modal.
    function closeModal() {

        modal.classList.remove("active");
        document.body.classList.remove("modal-open");

        if (rejectionWrap) rejectionWrap.style.display = "none";

        selectedForm = null;

        confirmButton.disabled = false;
        confirmButton.textContent = "CONFIRM";

    }


    // Click outside to close.
    modal.addEventListener("click", (event) => {

        if (event.target === modal) {
            closeModal();
        }

    });


    // Escape key.
    document.addEventListener("keydown", (event) => {

        if (
            event.key === "Escape" &&
            modal.classList.contains("active")
        ) {
            closeModal();
        }

    });

});