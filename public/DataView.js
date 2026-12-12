async function authoriseDataView() {
  const form = document.getElementById('authoriseDataViewButton');
  const userRefID = document.getElementById('userRefID').textContent?.trim(); //dataset służy do pobierania wartości atrybutów data-* z elementu HTML
  if (!form || !userRefID) return;

  if (form) {
    try {
      const serverResponse = await fetch('/auth/user/ip-info'); //poamaga uzyskać dostęp do endpointu

      if (!serverResponse.ok) {
        throw new Error('Failed to fetch auth data');
      }

      if (serverResponse.ok) {
        const authData = await serverResponse.json();

        console.log(authData);
        console.log(authData.ipInfo.lastLoginIp);
        console.log(authData.ipInfo.lastLoginDate);
        console.log(authData.ipInfo.knownIpHashes);

        if (
          authData.ipInfo.knownIpHashes &&
          authData.ipInfo.knownIpHashes.length > 0
        ) {
          const getIpIdentifier =
            authData.ipInfo.knownIpHashes[
              authData.ipInfo.knownIpHashes.length - 1
            ];
          const [ipHash, ipDate] = getIpIdentifier.split('|');

          console.log('Last known IP hash:', ipHash);
          console.log('Last known IP date:', ipDate);
        }

        document.getElementById('authUsersForm').style.filter = 'none';
        document.getElementById('authUsersForm').style.display = 'block';
      }
    } catch (error) {
      if (error instanceof Error) {
        console.error('Error fetching IP:', error.message);
        document.getElementById('authUsersForm').style.filter = 'blur(10px)';
        document.getElementById('authUsersForm').style.display = 'none';
      } else {
        return false;
      }
    }
  }
}
