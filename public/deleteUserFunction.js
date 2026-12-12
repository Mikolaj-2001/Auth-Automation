async function deleteUser() {
  const form = document.getElementById('deleteUserForm');
  const authIDInput = document.getElementById('userAuthID')?.textContent.trim();
  const userRefID = document.getElementById('userRef')?.textContent.trim();
  const userId = document.getElementById('userId')?.textContent.trim();

  if (!form) return false;
  if (!userRefID || !authIDInput || !userId) return false;

  if (
    !confirm(
      `Are you sure you want to continue this action for the user with Ref ID:${userRefID} 
       and this AuthID:${authIDInput}?`,
    )
  ) {
    return false; // Exit the function if the user cancels
  }

  if (form && userRefID && authIDInput && userId) {
    try {
      const response1 = await fetch(
        `/auth/user/delete/${encodeURIComponent(userRefID)}`,//encodeURIComponent ensures that the userRefID is safely included in the URL
        {
          method: 'POST',
          body: JSON.stringify({
            userId: userId,
            userRefID: userRefID,
            userAuthID: Number(authIDInput),
          }),
          headers: {
            //to służy do ustawienia nagłówków żądania HTTP, aby serwer wiedział, jakiego typu dane otrzymuje
            'Content-Type': 'application/json', //tutaj ustawiamy nagłówek, aby serwer wiedział, że przesyłamy dane w formacie JSON
          },
        },
      );

      if (response1.ok) {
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
