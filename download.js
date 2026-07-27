/**
 * ============================================================================
 * Payment Advice Module (Bulk NEFT/RTGS + Salary File Generation)
 * ----------------------------------------------------------------------------
 * Trigger: Bank Payment voucher, On Save.
 * Setup: Configure 'bank_payment_posting' as entry function in Focus.
 * ============================================================================
 */

var iRequestId = 1;
var FSessionId;
var validRows;
var requestsProcessed = [];

// Bank Payment header fields
var DocNo;
var DocDate;
var debitBankAccountId;  // Company's bank account master ID (source of funds)
var sNarration;
var PaymentType;         // NEFT / RTGS / CHEQUE
var FileSerialNumber;
var sRemarks;

// Bank Payment body collection (one row per beneficiary/payment line)
var voucherBodyRows = [];

// Cache: { accountMasterId: { ifsc, accountNumber, accountName, email, contact, accountType, name } }
var accountDetailsCache = {};

/**
 * Entry function – configure this name in Focus External Module on Bank Payment After Save.
 */
function bank_payment_posting(logDetails, rowin) {
  console.log("payment_advice :: bank_payment_posting :: entered");

  try {
    iRequestId = 1;
    requestsProcessed = [];
    voucherBodyRows = [];
    accountDetailsCache = {};

    FSessionId = logDetails.SessionId;

    Focus8WAPI.getFieldValue(
      "gettingHeaderDetails",
      ["DocNo", "Date", "CashBankAC", "sNarration", "PaymentType", "FileSerialNumber", "sRemarks"],
      Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION,
      false,
      iRequestId++
    );
  } catch (err) {
    alert("Exception in bank_payment_posting: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

async function gettingHeaderDetails(response) {
  console.log("payment_advice :: gettingHeaderDetails :: response", response);

  try {
    if (!response || !response.data) {
      alert("gettingHeaderDetails: No header data returned - check field IDs.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    DocNo              = response.data[0]?.FieldText || response.data[0]?.FieldValue;
    DocDate            = response.data[1]?.FieldValue;
    debitBankAccountId = response.data[2]?.FieldValue;
    sNarration         = response.data[3]?.FieldValue;

    // Resolve PaymentType dropdown (0 = NEFT, 1 = RTGS, 2 = Cheque)
    var pTypeVal  = response.data[4]?.FieldValue;
    var pTypeText = response.data[4]?.FieldText;
    PaymentType = "NEFT";
    if (pTypeVal === 1 || pTypeVal === "1" || (pTypeText && pTypeText.toString().toUpperCase() === "RTGS")) {
      PaymentType = "RTGS";
    } else if (pTypeVal === 2 || pTypeVal === "2" || (pTypeText && pTypeText.toString().toUpperCase() === "CHEQUE")) {
      PaymentType = "CHEQUE";
    }

    FileSerialNumber = response.data[5]?.FieldValue;
    sRemarks         = response.data[6]?.FieldValue;

    if (!DocNo) {
      alert("Bank Payment document number is empty. Cannot generate payment advice file.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    if (!debitBankAccountId) {
      alert("Cash/Bank (debit) account is not set on the voucher. Cannot generate file.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    Focus8WAPI.getBodyFieldValue(
      "gettingBodyRows",
      [""],
      Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION,
      false,
      iRequestId++
    );
  } catch (err) {
    alert("Exception in gettingHeaderDetails: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

async function gettingBodyRows(response) {
  console.log("payment_advice :: gettingBodyRows :: response", response);

  try {
    if (isRequestCompleted(response?.iRequestId, requestsProcessed)) {
      return;
    }
    requestsProcessed.push(response?.iRequestId);

    validRows = response?.RowsInfo?.iValidRows;

    if (!validRows || validRows === 0) {
      alert("No body rows found in Bank Payment voucher. Cannot generate payment advice file.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    for (let i = 1; i <= validRows; i++) {
      Focus8WAPI.getBodyFieldValue(
        "gettingBodyData",
        ["Account", "Amount", "Reference", "TransactionRemarks"],
        Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION,
        false,
        i,
        iRequestId++
      );
    }
  } catch (err) {
    alert("Exception in gettingBodyRows: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

async function gettingBodyData(response) {
  console.log("payment_advice :: gettingBodyData :: response", response);

  try {
    if (isRequestCompleted(response?.iRequestId, requestsProcessed)) {
      return;
    }
    requestsProcessed.push(response?.iRequestId);

    if (!response || !response.data) {
      alert("gettingBodyData: No body data returned - check field IDs.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    var rowDetails = {
      beneficiaryAccountId: response.data[0]?.FieldValue,  // Vendor or Employee Account Master ID
      Amount: response.data[1]?.FieldValue,
      Reference: response.data[2]?.FieldValue,
      TransactionRemarks: response.data[3]?.FieldValue,
    };

    voucherBodyRows.push(rowDetails);

    if (voucherBodyRows.length !== validRows) {
      return;
    }

    await fetchAccountMasters();
  } catch (err) {
    alert("Exception in gettingBodyData: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

/**
 * Fetches Core__Account master details (IFSC, account number, account name, email, contact, name, accountType)
 * for the debit account and every unique beneficiary (credit account) in the body.
 */
async function fetchAccountMasters() {
  console.log("payment_advice :: fetchAccountMasters :: voucherBodyRows", voucherBodyRows);

  // List of unique Account Master IDs to fetch details for (starts with company bank account ID)
  var uniqueAccountMasterIds = [debitBankAccountId];

  for (let j = 0; j < voucherBodyRows.length; j++) {
    var beneficiaryAccountId = voucherBodyRows[j].beneficiaryAccountId;
    if (beneficiaryAccountId && uniqueAccountMasterIds.indexOf(beneficiaryAccountId) === -1) {
      uniqueAccountMasterIds.push(beneficiaryAccountId);
    }
  }

  try {
    for (let k = 0; k < uniqueAccountMasterIds.length; k++) {
      var accountMasterId = uniqueAccountMasterIds[k];

      if (accountDetailsCache[accountMasterId]) {
        continue; // Skip if already fetched/cached
      }

      var masterUrl = `/focus8API/Screen/Masters/Core__Account/${accountMasterId}`;
      var masterResponse = await fetch(masterUrl, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          fSessionId: FSessionId,
        },
      });
      var masterJson = await masterResponse.json();

      if (masterJson.result == -1 || !masterJson.data || !masterJson.data[0]) {
        alert("Failed to fetch account master details for account ID " + accountMasterId);
        Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
        return;
      }

      var masterData = masterJson.data[0];

      accountDetailsCache[accountMasterId] = {
        ifsc:          masterData.sIFSCCode || "",
        accountNumber: masterData.sBankAccountNumber || "",
        accountName:   masterData.sBankAccountName || "",
        email:         masterData.sEMail || "",
        contact:       masterData.Contact || "",
        accountType:   masterData.iAccountType,
        name:          masterData.sName || ""
      };
    }
  } catch (err) {
    alert("Exception while fetching account master details: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
    return;
  }

  confirmAndGenerateFile();
}

/**
 * Prompt the user on save. Generates .txt format.
 */
function confirmAndGenerateFile() {
  console.log("payment_advice :: confirmAndGenerateFile :: accountDetailsCache", accountDetailsCache);

  try {
    var wantsFile = confirm("Do you want to generate .txt file?");

    if (wantsFile === true) {
      generateFile();
    }
  } catch (err) {
    alert("Exception in confirmAndGenerateFile: " + err.message);
  }

  Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
}

function generateFile() {
  try {
    var sep = "|";
    var ext = "txt";

    var vendorRows = [];
    var employeeRows = [];

    for (var i = 0; i < voucherBodyRows.length; i++) {
      var row = voucherBodyRows[i];
      var cachedAcc = accountDetailsCache[row.beneficiaryAccountId];
      if (!cachedAcc) {
        continue;
      }
      var category = resolveAccountCategory(cachedAcc);
      if (category === "Employee") {
        employeeRows.push(row);
      } else {
        vendorRows.push(row);
      }
    }

    console.log("payment_advice :: generateFile :: vendorRows", vendorRows, "employeeRows", employeeRows);

    if (vendorRows.length === 0 && employeeRows.length === 0) {
      alert("No Vendor or Employee rows found - nothing to generate.");
      return;
    }

    if (vendorRows.length > 0) {
      var neftContent = buildNeftRtgsFile(vendorRows, sep);
      downloadFile(neftContent, `NEFT_RTGS_${DocNo}.${ext}`);
    }

    if (employeeRows.length > 0) {
      var salaryContent = buildSalaryFile(employeeRows, sep);
      downloadFile(salaryContent, `SALARY_${DocNo}.${ext}`);
    }
  } catch (err) {
    console.error("payment_advice :: generateFile :: exception", err);
    alert("Exception in generateFile: " + err.message);
  }
}

/**
 * Bulk NEFT/RTGS Upload format (with beneficiary).
 */
function buildNeftRtgsFile(rows, sep) {
  var lines = [];
  var debit = accountDetailsCache[debitBankAccountId];
  console.log("payment_advice :: buildNeftRtgsFile :: debit account details:", debit);
  var fileSerial = truncate(FileSerialNumber || "", 6);
  var headerRemarks = truncate(sRemarks || sNarration || "", 500);

  // Row 1: FILEHDR, CorporateID, FileSerialNumber, EncryptionRequired, Remarks
  lines.push(
    ["FILEHDR", "Powersol", fileSerial, "N", headerRemarks].join(sep)
  );

  for (let i = 0; i < rows.length; i++) {
    var row = rows[i];
    var beneficiary = accountDetailsCache[row.beneficiaryAccountId];

    var pTypeCode = "NEFT";
    if (PaymentType === "RTGS") {
      pTypeCode = "RTGS";
    }

    var cleanDebitIFSC = truncate(debit.ifsc.replace(/\s+/g, ""), 11);
    var cleanDebitAcNo = truncate(debit.accountNumber.replace(/\s+/g, ""), 15);
    var cleanBeneIFSC = truncate(beneficiary.ifsc.replace(/\s+/g, ""), 11);
    var cleanBeneAcNo = truncate(beneficiary.accountNumber.replace(/\s+/g, ""), 24);
    var beneName = truncate(beneficiary.contact || beneficiary.accountName || beneficiary.name || "", 40);
    var beneEmail = truncate(beneficiary.email || "", 80);
    var rowRemarks = truncate(sRemarks || sNarration || "", 20);

    lines.push(
      [
        pTypeCode,
        cleanDebitIFSC,
        cleanDebitAcNo,
        cleanBeneIFSC,
        cleanBeneAcNo,
        "INR",
        parseFloat(row.Amount || 0).toFixed(2),
        truncate(row.TransactionRemarks || "", 140),
        beneName,
        beneEmail,
        rowRemarks
      ].join(sep)
    );
  }

  return lines.join("\r\n");
}

/**
 * Bulk Fund transfer within Union Bank (Salary File Upload) format.
 */
function buildSalaryFile(rows, sep) {
  var lines = [];
  var debit = accountDetailsCache[debitBankAccountId];
  console.log("payment_advice :: buildSalaryFile :: debit account details:", debit);
  var fileSerial = truncate(FileSerialNumber || "", 6);

  // Row 1: FILEHDR, CorporateID, FileSerialNumber
  lines.push(["FILEHDR", "Powersol", fileSerial].join(sep));

  var cleanDebitAcNo = truncate(debit.accountNumber.replace(/\s+/g, ""), 15);
  var debitSol = firstFive(cleanDebitAcNo);
  var netAmount = rows.reduce((sum, r) => sum + parseFloat(r.Amount || 0), 0);
  var debitRemarks = truncate(sRemarks || sNarration || "", 13);

  // Row 2: SOL ID of debit, Debit account number, Currency, DR, Net Amount, Remarks
  lines.push(
    [
      debitSol,
      cleanDebitAcNo,
      "INR",
      "DR",
      netAmount.toFixed(2),
      debitRemarks
    ].join(sep)
  );

  // Row 3+: SOL ID of credit, credit account number, Currency, CR, Amount, Remarks
  for (let i = 0; i < rows.length; i++) {
    var row = rows[i];
    var employee = accountDetailsCache[row.beneficiaryAccountId];

    var cleanEmpAcNo = truncate(employee.accountNumber.replace(/\s+/g, ""), 15);
    var empSol = firstFive(cleanEmpAcNo);
    var empRemarks = truncate(row.TransactionRemarks || "", 13);

    lines.push(
      [
        empSol,
        cleanEmpAcNo,
        "INR",
        "CR",
        parseFloat(row.Amount || 0).toFixed(2),
        empRemarks
      ].join(sep)
    );
  }

  return lines.join("\r\n");
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function resolveAccountCategory(cachedAcc) {
  var accType = cachedAcc.accountType;
  var name = (cachedAcc.name || "").toLowerCase();

  // Standard Focus iAccountType mappings: 36 is Employee, 6 is Vendor
  if (accType === 36 || name.indexOf("employee") !== -1 || name.indexOf("emp") !== -1) {
    return "Employee";
  }
  if (accType === 6 || name.indexOf("vendor") !== -1 || name.indexOf("supplier") !== -1) {
    return "Vendor";
  }

  return "Vendor"; // Default fallback
}

function truncate(value, maxLen) {
  if (value === undefined || value === null) {
    return "";
  }
  var str = value.toString();
  return str.length > maxLen ? str.substring(0, maxLen) : str;
}

function firstFive(accountNumber) {
  return (accountNumber || "").toString().substring(0, 5);
}

function downloadFile(content, filename) {
  var blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  var url = URL.createObjectURL(blob);
  var link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function isRequestCompleted(iRequestId, processedRequestsArray) {
  return processedRequestsArray.indexOf(iRequestId) !== -1;
}