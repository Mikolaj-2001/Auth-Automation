async function deleteUser() {
  const form = document.getElementById('deleteUserForm');
  const emailInput = document.getElementById('email')?.value;
  const authIDInput = document.getElementById('userAuthID')?.value;

  if (!form) return false;
  if (!emailInput || !authIDInput) return false;

  if (
    !confirm(
      `Are you sure you want to continue this action for the user with email:${emailInput} 
       and this AuthID:${authIDInput}?`,
    )
  ) {
    return false; // Exit the function if the user cancels
  }

  if (form && emailInput && authIDInput) {
    try {
      const response = await fetch('auth/delete', {
        method: 'DELETE',
        body: JSON.stringify({ email: emailInput, AuthID: authIDInput }),
        headers: {
          //to służy do ustawienia nagłówków żądania HTTP, aby serwer wiedział, jakiego typu dane otrzymuje
          'Content-Type': 'application/json', //tutaj ustawiamy nagłówek, aby serwer wiedział, że przesyłamy dane w formacie JSON
        },
      });
      if (response.ok) {
        alert('User deleted successfully.');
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
