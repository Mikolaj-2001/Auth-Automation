function ShowAuthID() {
  const authID = document.getElementById('registeredAuthID')?.textContent.trim();
  if (authID) {
    prompt('Save your Auth ID for login:', authID);
  }
}

ShowAuthID();//tu wywołujemy funkcję, aby pokazać Auth ID po zakończeniu rejestracji użytkownika
