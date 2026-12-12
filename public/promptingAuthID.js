function ShowAuthID() {
  const authID = document
    .getElementById('registeredAuthID')
    ?.textContent.trim();

  if (!authID) {
    return;
  }

  if (authID) {
    prompt('AuthID for login:', `${authID}`);
  }
}

ShowAuthID(); //tu wywołujemy funkcję, aby pokazać Auth ID po zakończeniu rejestracji użytkownika
