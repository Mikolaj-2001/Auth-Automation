function ShowAuthID() {
  const authID = document
    .getElementById('registeredAuthID')
    ?.textContent.trim();

  if (!authID) {
    throw new Error('Auth ID not found');
  }

  if (authID) {
    prompt('AuthID for login:', `${authID}`);
  }
}

ShowAuthID(); //tu wywołujemy funkcję, aby pokazać Auth ID po zakończeniu rejestracji użytkownika
