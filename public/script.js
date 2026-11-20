const startButton = document.getElementById("startButton");
const message = document.getElementById("message");

startButton.addEventListener("click", () => {
    message.textContent =
        "Незабаром тут з'явиться пошук співмешканців!";
});