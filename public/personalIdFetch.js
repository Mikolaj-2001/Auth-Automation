async function fetchLastPersonalID() {
  const button = document.getElementById('verifyButton');
  const PersonalID = document.getElementById('PersonalID');
  if (!button || !PersonalID) {
    return;
  }

  if (button && PersonalID) {
    try {
      const response = await fetch('/user/last-personal-id');
      const idData = await response.json();

      if (!response.ok) {
        throw new Error('Failed to fetch last personal ID');
      }

      if (!PersonalID.reportValidity()) {
        return;
      }

      if (response.ok) {
        if (
          idData &&
          idData.lastPersonalID &&
          typeof idData.lastPersonalID === 'number'
        ) {
          console.log('Last personal ID:', idData.lastPersonalID);
        }

        document.getElementById('registerButton').style.filter = 'none';
        document.getElementById('registerButton').style.display =
          'inline-block';
      }
    } catch (error) {
      if (error instanceof Error) {
        console.error('Failed to fetch last personal ID:', error.message);
        document.getElementById('registerButton').style.filter = 'blur(10px)';
        document.getElementById('registerButton').style.display = 'none';
      }
      return;
    }
  }
}
