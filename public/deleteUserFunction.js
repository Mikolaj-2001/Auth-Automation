async function deleteUser() {
  const form = document.getElementById('deleteUserForm');
  const authIDInput = document.getElementById('userAuthID')?.textContent.trim();
  const userRefID = document.getElementById('userRef')?.textContent.trim();

  if (!form) return false;
  if (!userRefID || !authIDInput) return false;

  if (
    !confirm(
      `Are you sure you want to continue this action for the user with Ref ID:${userRefID} 
       and this AuthID:${authIDInput}?`,
    )
  ) {
    return false; // Exit the function if the user cancels
  }

  if (form && userRefID && authIDInput) {
    try {
      const response = await fetch(`/auth/user/delete/${userRefID}`, {
        method: 'POST',
        body: JSON.stringify({
          userRefID: userRefID,
          userAuthID: Number(authIDInput),
        }),
        headers: {
          //to służy do ustawienia nagłówków żądania HTTP, aby serwer wiedział, jakiego typu dane otrzymuje
          'Content-Type': 'application/json', //tutaj ustawiamy nagłówek, aby serwer wiedział, że przesyłamy dane w formacie JSON
        },
      });
      if (response.ok) {
        alert('User deleted successfully.');
        window.location.assign('/user/register'); //tak przechodzimy do strony odpowiedzi serwera po usunięciu użytkownika
      } else {
        alert('Failed to delete user.');
      }
    } catch (error) {
      console.error(
        'Error occurred while fetching the user for deletion:',
        error,
      );
    }
  }
}
