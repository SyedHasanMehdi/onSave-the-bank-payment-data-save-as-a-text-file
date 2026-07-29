
var iRequestId = 1;
var FSessionId;
var validRows;
var requestsProcessed = [];

// Bank Payment header fields
var DocNo;
var DocDate;
var debitBankAccountId;  // Company's bank account master ID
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
  debugger;
  console.log("payment_advice :: gettingHeaderDetails :: response", response);

  try {
    if (!response || !response.data) {
      alert("gettingHeaderDetails: No header data returned - check field IDs.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    DocNo = response.data[0]?.FieldText || response.data[0]?.FieldValue;
    DocDate = response.data[1]?.FieldValue;
    debitBankAccountId = response.data[2]?.FieldValue;
    sNarration = response.data[3]?.FieldValue;

    // Resolve PaymentType dropdown (0 = NEFT, 1 = RTGS, 2 = Cheque)
    var pTypeVal = response.data[4]?.FieldValue;
    var pTypeText = response.data[4]?.FieldText;
    PaymentType = "NEFT";
    if (pTypeVal === 1 || pTypeVal === "1" || (pTypeText && pTypeText.toString().toUpperCase() === "RTGS")) {
      PaymentType = "RTGS";
    } else if (pTypeVal === 2 || pTypeVal === "2" || (pTypeText && pTypeText.toString().toUpperCase() === "CHEQUE")) {
      PaymentType = "CHEQUE";
    }

    FileSerialNumber = response.data[5]?.FieldValue;
    sRemarks = response.data[6]?.FieldValue;

    if (!DocNo) {
      alert("Bank Payment document number is empty. Cannot generate payment advice file.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    // Call executesqlquery to fetch all details at once
    await fetchSqlData(DocNo);

  } catch (err) {
    alert("Exception in gettingHeaderDetails: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

/**
 * Fetches all transaction data using the direct SQL execution endpoint
 */
async function fetchSqlData(docNo) {
  console.log("payment_advice :: fetchSqlData :: docNo", docNo);

  try {
    var query = `select hr.iDate,
details.sEMail as debitEmail,
details.sBankAccountName as debitBankAccountName,
details.sBankAccountNumber as debitBankAccountNumber,
details.sIFSCCode as debitIFSCCode,
acc1.sName as debitName,
extra.sNarration,
extra.FileSerialNumber,
extra.sRemarks,
details1.sEMail as creditEmail,
details1.sBankAccountName as creditBankAccountName,
details1.sBankAccountNumber as creditBankAccountNumber,
details1.sIFSCCode as creditIFSCCode,
acc.sName as creditName,
acc.iAccountType as creditAccountType,
dr.mAmount1,
extradr.TransactionRemarks 
from tCore_Header_0 Hr
join tCore_Data_0 dr on dr.iHeaderId=hr.iHeaderId
join tCore_HeaderData4865_0 extra on dr.iHeaderId=extra.iHeaderId
join tCore_Data4865_0 extradr on extradr.iBodyId=dr.iBodyId
join mCore_Account acc on acc.iMasterId=dr.iCode
join mCore_Account acc1 on acc1.iMasterId=dr.iBookNo
join muCore_Account_Details details on details.iMasterId=dr.iBookNo
join muCore_Account_Details details1 on details1.iMasterId=dr.iCode
where iVoucherType=4865 and sVoucherNo='${docNo}'`;

    console.log("payment_advice :: fetchSqlData :: query", query);

    var sqlUrl = `/focus8API/utility/executesqlquery`;
    var sqlResponse = await fetch(sqlUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        fSessionId: FSessionId,
      },
      body: JSON.stringify({
        data: [
          { Query: query }
        ]
      }),
    });

    var sqlJson = await sqlResponse.json();
    console.log("payment_advice :: fetchSqlData :: sqlJson", sqlJson);

    var actualRows = [];
    if (sqlJson.data && sqlJson.data[0] && Array.isArray(sqlJson.data[0].Table)) {
      actualRows = sqlJson.data[0].Table;
    } else if (Array.isArray(sqlJson.data)) {
      actualRows = sqlJson.data;
    }

    if (sqlJson.result === -1 || actualRows.length === 0) {
      alert("Failed to fetch transaction data or no matching records found for voucher number: " + docNo);
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    confirmAndGenerateFile(actualRows);
  } catch (err) {
    alert("Exception in fetchSqlData: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

function confirmAndGenerateFile(data) {
  console.log("payment_advice :: confirmAndGenerateFile :: data", data);

  try {
    var wantsFile = confirm("Do you want to generate .txt file?");

    if (wantsFile === true) {
      generateFile(data);
    }
  } catch (err) {
    alert("Exception in confirmAndGenerateFile: " + err.message);
  }

  Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
}

function generateFile(data) {
  try {
    var sep = "|";
    var ext = "txt";

    var vendorRows = [];
    var employeeRows = [];

    for (var i = 0; i < data.length; i++) {
      var row = data[i];
      var category = resolveAccountCategory(row);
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
      downloadFile(neftContent, `Bulk_Fund_Transfer_${DocNo}.${ext}`);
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

// Bulk NEFT/RTGS Upload format (with beneficiary).
function buildNeftRtgsFile(rows, sep) {
  var lines = [];
  var debit = {
    ifsc: rows[0].debitIFSCCode || "",
    accountNumber: rows[0].debitBankAccountNumber || "",
    accountName: rows[0].debitBankAccountName || "",
    name: rows[0].debitName || ""
  };

  console.log("payment_advice :: buildNeftRtgsFile :: debit account details:", debit);
  var fileSerial = truncate(rows[0].FileSerialNumber || FileSerialNumber || "", 6);
  var headerRemarks = truncate(rows[0].sRemarks || rows[0].sNarration || sRemarks || sNarration || "", 500);

  // Row 1: FILEHDR, CorporateID, FileSerialNumber, EncryptionRequired, Remarks
  lines.push(
    ["FILEHDR", "Powersol", fileSerial, "N", headerRemarks].join(sep)
  );

  for (let i = 0; i < rows.length; i++) {
    var row = rows[i];
    var beneficiary = {
      ifsc: row.creditIFSCCode || "",
      accountNumber: row.creditBankAccountNumber || "",
      accountName: row.creditBankAccountName || "",
      name: row.creditName || "",
      email: row.creditEmail || ""
    };

    var pTypeCode = "NEFT";
    if (PaymentType === "RTGS") {
      pTypeCode = "RTGS";
    }

    var cleanDebitIFSC = truncate(debit.ifsc.replace(/\s+/g, ""), 11);
    var cleanDebitAcNo = truncate(debit.accountNumber.replace(/\s+/g, ""), 15);
    var cleanBeneIFSC = truncate(beneficiary.ifsc.replace(/\s+/g, ""), 11);
    var cleanBeneAcNo = truncate(beneficiary.accountNumber.replace(/\s+/g, ""), 24);
    var beneName = truncate(beneficiary.accountName || beneficiary.name || "", 40);
    var beneEmail = truncate(beneficiary.email || "", 80);
    var rowRemarks = truncate(rows[0].sRemarks || rows[0].sNarration || sRemarks || sNarration || "", 20);

    lines.push(
      [
        pTypeCode,
        cleanDebitIFSC,
        cleanDebitAcNo,
        cleanBeneIFSC,
        cleanBeneAcNo,
        "INR",
        Math.abs(parseFloat(row.mAmount1 || 0)).toFixed(2),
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
  var debit = {
    ifsc: rows[0].debitIFSCCode || "",
    accountNumber: rows[0].debitBankAccountNumber || "",
    accountName: rows[0].debitBankAccountName || "",
    name: rows[0].debitName || ""
  };

  console.log("payment_advice :: buildSalaryFile :: debit account details:", debit);
  var fileSerial = truncate(rows[0].FileSerialNumber || FileSerialNumber || "", 6);

  // Row 1: FILEHDR, CorporateID, FileSerialNumber
  lines.push(["FILEHDR", "Powersol", fileSerial].join(sep));

  var cleanDebitAcNo = truncate(debit.accountNumber.replace(/\s+/g, ""), 15);
  var debitSol = firstFive(cleanDebitAcNo);
  var netAmount = rows.reduce((sum, r) => sum + Math.abs(parseFloat(r.mAmount1 || 0)), 0);
  var debitRemarks = truncate(rows[0].sRemarks || rows[0].sNarration || sRemarks || sNarration || "", 13);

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
    var beneficiary = {
      ifsc: row.creditIFSCCode || "",
      accountNumber: row.creditBankAccountNumber || "",
      accountName: row.creditBankAccountName || "",
      name: row.creditName || ""
    };

    var cleanEmpAcNo = truncate(beneficiary.accountNumber.replace(/\s+/g, ""), 15);
    var empSol = firstFive(cleanEmpAcNo);
    var empRemarks = truncate(row.TransactionRemarks || "", 13);

    lines.push(
      [
        empSol,
        cleanEmpAcNo,
        "INR",
        "CR",
        Math.abs(parseFloat(row.mAmount1 || 0)).toFixed(2),
        empRemarks
      ].join(sep)
    );
  }

  return lines.join("\r\n");
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function resolveAccountCategory(row) {
  var accType = row.creditAccountType;
  var name = (row.creditName || "").toLowerCase();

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